package io.github.deepseekbridge;

import android.content.Context;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.File;
import java.io.IOException;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Shizuku-backed headless Virtual Display controller.
 * Creates a secondary virtual display, launches apps onto it without taking over
 * the user's main screen, captures screenshots directly server-side via screencap -d,
 * and injects isolated input events via input -d.
 */
public final class VirtualDisplayController {
    private static final Pattern DISPLAY_ID_PAT = Pattern.compile("DisplayDeviceInfo\\{\"([^\"]+)\"[^\\n]*\\}\\s*[\\s\\S]{0,240}?mDisplayId=(\\d+)");
    private static final Pattern SIMPLE_OVERLAY_PAT = Pattern.compile("Overlay #\\d+[\\s\\S]{0,300}?displayId=(\\d+)");
    private static final Pattern ANY_NONZERO_DISPLAY = Pattern.compile("mDisplayId=([1-9]\\d*)");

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

    private static int detectVirtualDisplayId(String dumpsysOut) {
        if (dumpsysOut == null || dumpsysOut.isEmpty()) return -1;
        Matcher m1 = SIMPLE_OVERLAY_PAT.matcher(dumpsysOut);
        if (m1.find()) {
            try { return Integer.parseInt(m1.group(1)); } catch (Exception ignored) {}
        }
        Matcher m2 = DISPLAY_ID_PAT.matcher(dumpsysOut);
        while (m2.find()) {
            String name = m2.group(1);
            int id = Integer.parseInt(m2.group(2));
            if (id > 0 && (name.contains("Overlay") || name.contains("Virtual") || name.contains("Simulate"))) {
                return id;
            }
        }
        Matcher m3 = ANY_NONZERO_DISPLAY.matcher(dumpsysOut);
        int lastId = -1;
        while (m3.find()) {
            try { lastId = Integer.parseInt(m3.group(1)); } catch (Exception ignored) {}
        }
        return lastId;
    }

    private static JSONArray parseDisplays(String dumpsysOut) {
        JSONArray arr = new JSONArray();
        if (dumpsysOut == null) return arr;
        Matcher m = Pattern.compile("mDisplayId=(\\d+)").matcher(dumpsysOut);
        java.util.Set<Integer> seen = new java.util.LinkedHashSet<>();
        while (m.find()) {
            try {
                int id = Integer.parseInt(m.group(1));
                if (seen.add(id)) arr.put(id);
            } catch (Exception ignored) {}
        }
        return arr;
    }

    public static JSONObject tool(Context context, JSONObject args) throws Exception {
        requireShizuku();
        String action = args.optString("action", "status").trim();

        if ("status".equals(action)) {
            String setting = sh("settings get global overlay_display_devices", 8000L).trim();
            String dump = sh("dumpsys display | grep -E 'mDisplayId=|Overlay #|DisplayDeviceInfo' | head -n 60", 10000L);
            int vid = detectVirtualDisplayId(dump);
            return new JSONObject()
                    .put("ok", true)
                    .put("active", vid > 0)
                    .put("displayId", vid)
                    .put("overlaySetting", "null".equals(setting) ? "" : setting)
                    .put("displays", parseDisplays(dump));
        }

        if ("create".equals(action)) {
            int w = Math.max(360, Math.min(1440, args.optInt("width", 720)));
            int h = Math.max(640, Math.min(2560, args.optInt("height", 1280)));
            int dpi = Math.max(160, Math.min(480, args.optInt("dpi", 240)));
            String spec = w + "x" + h + "/" + dpi;
            sh("settings put global overlay_display_devices '" + spec + "'", 8000L);
            try { Thread.sleep(500L); } catch (InterruptedException ignored) {}
            String dump = sh("dumpsys display | grep -E 'mDisplayId=|Overlay #|DisplayDeviceInfo' | head -n 80", 10000L);
            int vid = detectVirtualDisplayId(dump);
            if (vid <= 0) {
                try { Thread.sleep(600L); } catch (InterruptedException ignored) {}
                dump = sh("dumpsys display | grep -E 'mDisplayId=|Overlay #|DisplayDeviceInfo' | head -n 80", 10000L);
                vid = detectVirtualDisplayId(dump);
            }
            return new JSONObject()
                    .put("ok", vid > 0)
                    .put("displayId", vid)
                    .put("spec", spec)
                    .put("displays", parseDisplays(dump))
                    .put("notice", vid > 0
                            ? "虚拟副屏已创建 (displayId=" + vid + ", " + spec + ")，可直接 launch 目标应用并后台截屏操控"
                            : "已写入虚拟副屏配置 (" + spec + ")，但系统尚未返回新 displayId，请稍后 status 复查");
        }

        if ("destroy".equals(action)) {
            sh("settings delete global overlay_display_devices", 8000L);
            return new JSONObject().put("ok", true).put("destroyed", true).put("notice", "已关闭并销毁虚拟副屏");
        }

        int displayId = args.optInt("display_id", -1);
        if (displayId <= 0) {
            String dump = sh("dumpsys display | grep -E 'mDisplayId=|Overlay #|DisplayDeviceInfo' | head -n 60", 10000L);
            displayId = detectVirtualDisplayId(dump);
        }
        if (displayId <= 0) {
            throw new IOException("当前没有活跃的虚拟副屏，请先调用 virtual_display(action='create')");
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
            return new JSONObject()
                    .put("ok", true)
                    .put("displayId", displayId)
                    .put("package", pkg)
                    .put("component", resolved)
                    .put("stdout", out.trim());
        }

        if ("screenshot".equals(action)) {
            File dir = new File(context.getCacheDir(), "app-captures");
            if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("无法创建截图目录");
            String tmpRemote = "/data/local/tmp/inkvoy-vd-" + UUID.randomUUID() + ".png";
            File localFile = new File(dir, "vd-" + UUID.randomUUID() + ".png");
            try {
                sh("screencap -d " + displayId + " -p " + tmpRemote + " && chmod 644 " + tmpRemote, 12000L);
                sh("cp " + tmpRemote + " " + localFile.getAbsolutePath() + " && rm -f " + tmpRemote, 8000L);
            } catch (Exception e) {
                try { ShizukuBridge.exec("rm -f " + tmpRemote, 4000L); } catch (Exception ignored) {}
                throw e;
            }
            if (!localFile.isFile() || localFile.length() < 100) {
                localFile.delete();
                throw new IOException("虚拟副屏截图为空，请确认目标应用已渲染在 displayId=" + displayId);
            }
            return new JSONObject()
                    .put("ok", true)
                    .put("displayId", displayId)
                    .put("captureFile", localFile.getAbsolutePath())
                    .put("notice", "已直接从虚拟副屏抓取画面（不依赖主屏悬浮窗）");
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
