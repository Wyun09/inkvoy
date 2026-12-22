package io.github.deepseekbridge;

import android.content.Context;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.PrintWriter;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

/**
 * Shizuku-backed true headless Virtual Display controller.
 * Spawns VirtualDisplayDaemon (uid 2000 via app_process) with an ImageReader Surface:
 *  - Zero main-screen overlay window (no overlay_display_devices alpha window)
 *  - Direct ImageReader frame capture (fixes Android 13+ screencap -d physical-ID-only failure)
 *  - Post-launch Activity liveness check on Display #<id> (catches ColorOS onTaskRemoved)
 */
public final class VirtualDisplayController {
    private static final int DAEMON_PORT = VirtualDisplayDaemon.DEFAULT_PORT;
    private static final String LOG_PATH = "/data/local/tmp/inkvoy-vdd.log";

    private VirtualDisplayController() {}

    private static void requireShizuku() throws IOException {
        if (!ShizukuBridge.isBinderAlive() || !ShizukuBridge.checkSelfPermission()) {
            throw new IOException("虚拟副屏需要 Shizuku 已启动并完成授权，请先在设置中授权 Shizuku");
        }
    }

    private static String sh(String cmd, long timeoutMs) throws Exception {
        JSONObject res = ShizukuBridge.exec(cmd, timeoutMs);
        if (res == null) throw new IOException("Shizuku 命令无响应");
        String out = res.optString("stdout", "");
        String err = res.optString("stderr", "");
        int code = res.optInt("exitCode", -1);
        if (code != 0 && out.trim().isEmpty()) {
            throw new IOException("Shizuku 执行失败 (" + code + "): " + (err.isEmpty() ? cmd : err.trim()));
        }
        return out;
    }

    private static JSONObject ipc(String command, int timeoutMs) {
        try (Socket socket = new Socket()) {
            socket.connect(new InetSocketAddress("127.0.0.1", DAEMON_PORT), 1200);
            socket.setSoTimeout(timeoutMs);
            PrintWriter out = new PrintWriter(new OutputStreamWriter(socket.getOutputStream(), StandardCharsets.UTF_8), true);
            BufferedReader in = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
            out.println(command);
            String line = in.readLine();
            if (line == null || line.trim().isEmpty()) return null;
            return new JSONObject(line);
        } catch (Exception ignored) {
            return null;
        }
    }

    private static String readDaemonLog() {
        try {
            return sh("tail -n 12 " + LOG_PATH + " 2>/dev/null || true", 4000L).trim();
        } catch (Exception ignored) {
            return "";
        }
    }

    private static JSONObject checkDisplayTasks(int displayId, String expectedPkg) {
        JSONObject info = new JSONObject();
        JSONArray tasks = new JSONArray();
        boolean alive = false;
        try {
            String cmd = "dumpsys activity activities | awk '/Display #" + displayId + " /,/^  Display #/' | head -n 60";
            String dump = sh(cmd, 8000L);
            for (String line : dump.split("\n")) {
                String t = line.trim();
                if (t.startsWith("* Task{") || t.contains("topResumedActivity=") || t.contains("packageName=")) {
                    tasks.put(t);
                }
                if (expectedPkg != null && !expectedPkg.isEmpty() && t.contains(expectedPkg)) {
                    alive = true;
                }
            }
            info.put("alive", alive).put("tasks", tasks);
        } catch (Exception e) {
            try {
                info.put("alive", false).put("error", e.getMessage());
            } catch (Exception ignored) {}
        }
        return info;
    }

    public static JSONObject tool(Context context, JSONObject args) throws Exception {
        requireShizuku();
        String action = args.optString("action", "status").trim();

        if ("status".equals(action)) {
            JSONObject st = ipc("STATUS", 2000);
            if (st != null && st.optBoolean("ok")) {
                int vid = st.optInt("displayId", -1);
                st.put("active", vid > 0);
                st.put("mode", "headless-imagereader");
                return st;
            }
            return new JSONObject()
                    .put("ok", true)
                    .put("active", false)
                    .put("displayId", -1)
                    .put("mode", "headless-imagereader")
                    .put("notice", "当前无运行中的无头虚拟副屏，可调用 action='create' 创建");
        }

        if ("destroy".equals(action)) {
            ipc("QUIT", 2000);
            try { ShizukuBridge.exec("pkill -f VirtualDisplayDaemon 2>/dev/null || true", 4000L); } catch (Exception ignored) {}
            // Also clean up any legacy overlay setting if user had one from v1.3.6
            try { ShizukuBridge.exec("settings delete global overlay_display_devices 2>/dev/null || true", 4000L); } catch (Exception ignored) {}
            return new JSONObject().put("ok", true).put("destroyed", true).put("notice", "已关闭并销毁无头虚拟副屏");
        }

        if ("create".equals(action)) {
            int w = Math.max(360, Math.min(1440, args.optInt("width", 720)));
            int h = Math.max(640, Math.min(2560, args.optInt("height", 1280)));
            int dpi = Math.max(160, Math.min(480, args.optInt("dpi", 240)));

            // Stop any stale daemon first
            ipc("QUIT", 1500);
            try { ShizukuBridge.exec("pkill -f VirtualDisplayDaemon 2>/dev/null || true", 4000L); } catch (Exception ignored) {}
            try { ShizukuBridge.exec("settings delete global overlay_display_devices 2>/dev/null || true", 4000L); } catch (Exception ignored) {}

            String pkgName = context.getPackageName();
            String launchCmd = "APK=$(pm path " + pkgName + " | head -n 1 | sed 's/^package://'); "
                    + "rm -f " + LOG_PATH + "; "
                    + "nohup sh -c \"CLASSPATH=$APK app_process / io.github.deepseekbridge.VirtualDisplayDaemon "
                    + w + " " + h + " " + dpi + " " + DAEMON_PORT + "\" >" + LOG_PATH + " 2>&1 </dev/null &";
            sh(launchCmd, 8000L);

            JSONObject st = null;
            for (int i = 0; i < 18; i++) {
                try { Thread.sleep(200L); } catch (InterruptedException ignored) {}
                st = ipc("STATUS", 1500);
                if (st != null && st.optBoolean("ok") && st.optInt("displayId", -1) > 0) {
                    break;
                }
            }
            if (st == null || !st.optBoolean("ok") || st.optInt("displayId", -1) <= 0) {
                String log = readDaemonLog();
                throw new IOException("无头虚拟副屏启动失败：" + (log.isEmpty() ? "未收到守护进程响应" : log));
            }
            int vid = st.optInt("displayId", -1);
            return new JSONObject()
                    .put("ok", true)
                    .put("displayId", vid)
                    .put("spec", w + "x" + h + "/" + dpi)
                    .put("mode", "headless-imagereader")
                    .put("notice", "真正无头虚拟副屏已创建 (displayId=" + vid + ", " + w + "x" + h + "/" + dpi + ")，主屏无悬浮小窗，支持直接截屏与输入注入");
        }

        JSONObject st = ipc("STATUS", 2000);
        int displayId = args.optInt("display_id", -1);
        if (displayId <= 0 && st != null && st.optBoolean("ok")) {
            displayId = st.optInt("displayId", -1);
        }
        if (displayId <= 0) {
            throw new IOException("当前没有活跃的无头虚拟副屏，请先调用 virtual_display(action='create')");
        }

        if ("launch".equals(action)) {
            String pkg = args.optString("package", "").trim();
            if (!pkg.matches("[a-zA-Z0-9_]+(?:\\.[a-zA-Z0-9_]+)+")) {
                throw new IOException("包名格式无效：" + pkg);
            }
            String resolved = sh("cmd package resolve-activity --brief " + pkg + " | tail -n 1", 8000L).trim();
            String cmd;
            if (resolved.contains("/") && !resolved.contains(" ")) {
                cmd = "am start --display " + displayId + " -n " + resolved;
            } else {
                cmd = "am start --display " + displayId + " -a android.intent.action.MAIN -c android.intent.category.LAUNCHER " + pkg;
            }
            String out = sh(cmd, 12000L);
            // Verify the activity actually stayed alive on Display #<displayId> (catches ColorOS onTaskRemoved)
            try { Thread.sleep(500L); } catch (InterruptedException ignored) {}
            JSONObject check = checkDisplayTasks(displayId, pkg);
            boolean alive = check.optBoolean("alive", false);
            JSONObject resp = new JSONObject()
                    .put("ok", alive)
                    .put("verified", alive)
                    .put("displayId", displayId)
                    .put("package", pkg)
                    .put("component", resolved)
                    .put("stdout", out.trim());
            if (!alive) {
                resp.put("error", "应用 " + pkg + " 已执行启动但未在虚拟副屏 (displayId=" + displayId + ") 存活，可能被系统多屏策略自动移出（例如 ColorOS 系统设置）");
                resp.put("displayTasks", check.optJSONArray("tasks"));
            }
            return resp;
        }

        if ("screenshot".equals(action)) {
            if (st == null || !st.optBoolean("ok")) {
                throw new IOException("无头虚拟副屏守护进程未运行，请重新调用 action='create'");
            }
            File dir = new File(context.getCacheDir(), "app-captures");
            if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("无法创建截图目录");
            boolean dataSaver = args.optBoolean("data_saver", true);
            boolean forceFull = args.optBoolean("force_full", false);
            int maxEdge = args.optInt("max_edge", dataSaver ? 720 : 1280);
            int quality = args.optInt("quality", dataSaver ? 68 : 85);

            JSONObject shot = ipc("SHOT_OPT " + maxEdge + " " + quality + " " + (forceFull ? 1 : 0), 10000);
            if (shot == null) {
                shot = ipc("SHOT_B64", 10000);
            }
            if (shot == null || !shot.optBoolean("ok")) {
                String err = shot != null ? shot.optString("error", "截屏无响应") : "截屏通信超时";
                throw new IOException("虚拟副屏截屏失败：" + err);
            }
            if (shot.optBoolean("unchanged", false)) {
                double diff = shot.optDouble("diffPercent", 0.0);
                return new JSONObject()
                        .put("ok", true)
                        .put("unchanged", true)
                        .put("displayId", displayId)
                        .put("diffPercent", diff)
                        .put("framesSkipped", shot.optInt("framesSkipped", 0))
                        .put("bytesSaved", shot.optLong("bytesSaved", 0L))
                        .put("notice", "虚拟副屏画面与上一帧几乎无变化（差异 " + diff + "%），已跳过重复传图以节省流量与 Token；如需强制重传可传 force_full=true");
            }
            String b64 = shot.optString("base64", "");
            if (b64.isEmpty()) {
                throw new IOException("虚拟副屏截屏返回数据为空");
            }
            boolean isJpg = "jpeg".equalsIgnoreCase(shot.optString("format", ""));
            File localFile = new File(dir, "vd-" + UUID.randomUUID() + (isJpg ? ".jpg" : ".png"));
            byte[] imgBytes = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
            try (java.io.FileOutputStream fos = new java.io.FileOutputStream(localFile)) {
                fos.write(imgBytes);
            }
            if (!localFile.isFile() || localFile.length() < 100) {
                localFile.delete();
                throw new IOException("虚拟副屏截图为空，请确认目标应用已在 displayId=" + displayId + " 渲染画面");
            }
            return new JSONObject()
                    .put("ok", true)
                    .put("unchanged", false)
                    .put("displayId", displayId)
                    .put("width", shot.optInt("width", 0))
                    .put("height", shot.optInt("height", 0))
                    .put("bytes", localFile.length())
                    .put("diffPercent", shot.optDouble("diffPercent", 100.0))
                    .put("captureFile", localFile.getAbsolutePath())
                    .put("skipDedupe", true)
                    .put("notice", "已通过省流量无头 IPC 获取虚拟副屏画面（" + (localFile.length() / 1024) + " KB，零临时文件、不遮挡主屏）");
        }

        if ("tap".equals(action)) {
            int x = (int) Math.round(args.getDouble("x"));
            int y = (int) Math.round(args.getDouble("y"));
            sh("input -d " + displayId + " tap " + x + " " + y, 8000L);
            return new JSONObject().put("ok", true).put("displayId", displayId).put("action", "tap").put("x", x).put("y", y);
        }

        if ("swipe".equals(action)) {
            int x1 = (int) Math.round(args.getDouble("x"));
            int y1 = (int) Math.round(args.getDouble("y"));
            int x2 = (int) Math.round(args.getDouble("end_x"));
            int y2 = (int) Math.round(args.getDouble("end_y"));
            int ms = Math.max(80, Math.min(1200, args.optInt("duration_ms", 300)));
            sh("input -d " + displayId + " swipe " + x1 + " " + y1 + " " + x2 + " " + y2 + " " + ms, 10000L);
            return new JSONObject().put("ok", true).put("displayId", displayId).put("action", "swipe");
        }

        if ("text".equals(action)) {
            String raw = args.optString("text", "");
            if (raw.isEmpty()) throw new IOException("text 不能为空");
            String escaped = raw.replace(" ", "%s").replace("'", "\\'").replace("\"", "\\\"");
            sh("input -d " + displayId + " text \"" + escaped + "\"", 8000L);
            return new JSONObject().put("ok", true).put("displayId", displayId).put("action", "text");
        }

        if ("keyevent".equals(action)) {
            String key = args.optString("key", "KEYCODE_BACK").trim();
            if (!key.matches("[A-Za-z0-9_]+")) throw new IOException("无效按键码：" + key);
            sh("input -d " + displayId + " keyevent " + key, 8000L);
            return new JSONObject().put("ok", true).put("displayId", displayId).put("action", "keyevent").put("key", key);
        }

        throw new IOException("不支持的 virtual_display 操作：" + action);
    }
}
