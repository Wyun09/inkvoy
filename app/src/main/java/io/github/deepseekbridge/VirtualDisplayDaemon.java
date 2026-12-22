package io.github.deepseekbridge;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.os.Process;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.PrintWriter;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;

/**
 * Headless Virtual Display daemon executed under Shizuku (uid 2000 / com.android.shell) via app_process.
 * Creates a true headless VirtualDisplay backed by an ImageReader Surface (zero main-screen
 * overlay window, zero screencap -d dependency) and serves local IPC commands on 127.0.0.1.
 */
public final class VirtualDisplayDaemon {
    public static final int DEFAULT_PORT = 18791;

    // Hidden DisplayManager flags on Android 11-15
    private static final int FLAG_SUPPORTS_TOUCH = 1 << 6;
    private static final int FLAG_ROTATES_WITH_CONTENT = 1 << 7;
    private static final int FLAG_DESTROY_CONTENT_ON_REMOVAL = 1 << 8;
    private static final int FLAG_SHOULD_SHOW_SYSTEM_DECORATIONS = 1 << 9;
    private static final int FLAG_TRUSTED = 1 << 10;

    private static final Object FRAME_LOCK = new Object();
    private static Bitmap latestBitmap = null;
    private static long latestFrameTime = 0L;
    private static int vdWidth = 720;
    private static int vdHeight = 1280;
    private static int vdDpi = 240;
    private static int vdDisplayId = -1;
    private static int vdFlagsUsed = 0;
    private static volatile boolean running = true;

    public static void main(String[] args) {
        int width = args.length > 0 ? parseInt(args[0], 720) : 720;
        int height = args.length > 1 ? parseInt(args[1], 1280) : 1280;
        int dpi = args.length > 2 ? parseInt(args[2], 240) : 240;
        int port = args.length > 3 ? parseInt(args[3], DEFAULT_PORT) : DEFAULT_PORT;

        vdWidth = Math.max(360, Math.min(1440, width));
        vdHeight = Math.max(640, Math.min(2560, height));
        vdDpi = Math.max(160, Math.min(480, dpi));

        VirtualDisplay vd = null;
        ImageReader reader = null;
        HandlerThread imgThread = null;
        ServerSocket server = null;

        try {
            if (Looper.getMainLooper() == null) {
                Looper.prepareMainLooper();
            }

            Context shellCtx = obtainMatchingUidContext();
            DisplayManager dm = (DisplayManager) shellCtx.getSystemService(Context.DISPLAY_SERVICE);
            if (dm == null) {
                throw new IllegalStateException("DisplayManager unavailable in app_process");
            }

            imgThread = new HandlerThread("inkvoy-vd-img");
            imgThread.start();
            Handler imgHandler = new Handler(imgThread.getLooper());

            reader = ImageReader.newInstance(vdWidth, vdHeight, PixelFormat.RGBA_8888, 2);
            reader.setOnImageAvailableListener(r -> captureLatest(r), imgHandler);

            vd = createHeadlessDisplay(dm, vdWidth, vdHeight, vdDpi, reader);
            vdDisplayId = vd.getDisplay().getDisplayId();

            server = new ServerSocket(port, 8, InetAddress.getByName("127.0.0.1"));
            System.out.println("INKVOY_VD_READY displayId=" + vdDisplayId + " port=" + port + " flags=" + vdFlagsUsed);
            System.out.flush();

            final ImageReader activeReader = reader;
            while (running) {
                Socket client = null;
                try {
                    client = server.accept();
                    client.setSoTimeout(8000);
                    handleClient(client, activeReader);
                } catch (Throwable t) {
                    if (!running) break;
                } finally {
                    if (client != null) {
                        try { client.close(); } catch (Throwable ignored) {}
                    }
                }
            }
        } catch (Throwable t) {
            System.err.println("INKVOY_VD_ERROR: " + t.getClass().getName() + ": " + t.getMessage());
            t.printStackTrace(System.err);
            System.exit(1);
        } finally {
            if (server != null) { try { server.close(); } catch (Throwable ignored) {} }
            if (vd != null) { try { vd.release(); } catch (Throwable ignored) {} }
            if (reader != null) { try { reader.close(); } catch (Throwable ignored) {} }
            if (imgThread != null) { try { imgThread.quitSafely(); } catch (Throwable ignored) {} }
            synchronized (FRAME_LOCK) {
                if (latestBitmap != null) {
                    latestBitmap.recycle();
                    latestBitmap = null;
                }
            }
        }
    }

    /**
     * Returns a Context whose packageName/opPackageName matches Process.myUid().
     * Under Shizuku (uid 2000), ActivityThread.systemMain().getSystemContext() reports
     * packageName="android" (uid 1000), which DisplayManagerService rejects with
     * SecurityException("packageName must match the calling uid"). Switching to
     * "com.android.shell" fixes the uid/package check on Android 11-15.
     */
    private static Context obtainMatchingUidContext() throws Exception {
        Class<?> atClass = Class.forName("android.app.ActivityThread");
        Method systemMain = atClass.getMethod("systemMain");
        Object at = systemMain.invoke(null);
        Method getSystemContext = atClass.getMethod("getSystemContext");
        Context sysCtx = (Context) getSystemContext.invoke(at);
        if (sysCtx == null) {
            throw new IllegalStateException("ActivityThread.getSystemContext() returned null");
        }

        String targetPkg = Process.myUid() == Process.SHELL_UID ? "com.android.shell" : null;
        if (targetPkg == null) {
            String[] pkgs = sysCtx.getPackageManager().getPackagesForUid(Process.myUid());
            if (pkgs != null && pkgs.length > 0) targetPkg = pkgs[0];
        }
        if (targetPkg == null || targetPkg.isEmpty()) {
            return sysCtx;
        }

        Context ctx = sysCtx;
        try {
            ctx = sysCtx.createPackageContext(targetPkg, Context.CONTEXT_IGNORE_SECURITY);
        } catch (Throwable ignored) {
            try {
                ctx = sysCtx.createPackageContext(targetPkg, 0);
            } catch (Throwable ignored2) {
                ctx = sysCtx;
            }
        }

        // Ensure mOpPackageName / mBasePackageName match targetPkg on ROMs where createPackageContext keeps "android"
        forceField(ctx, "mOpPackageName", targetPkg);
        forceField(ctx, "mBasePackageName", targetPkg);
        return ctx;
    }

    private static void forceField(Object obj, String fieldName, String value) {
        Class<?> cls = obj.getClass();
        while (cls != null) {
            try {
                Field f = cls.getDeclaredField(fieldName);
                f.setAccessible(true);
                f.set(obj, value);
                return;
            } catch (Throwable ignored) {
                cls = cls.getSuperclass();
            }
        }
    }

    /**
     * Avoids VIRTUAL_DISPLAY_FLAG_PUBLIC (which requires CAPTURE_VIDEO_OUTPUT that shell uid lacks
     * on ColorOS / Android 13) and tries progressively safer non-public flag combinations, matching
     * scrcpy's --new-display behavior.
     */
    private static VirtualDisplay createHeadlessDisplay(DisplayManager dm, int w, int h, int dpi, ImageReader reader) {
        int ownContent = DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY;
        int baseInteractive = ownContent
                | FLAG_SUPPORTS_TOUCH
                | FLAG_ROTATES_WITH_CONTENT
                | FLAG_DESTROY_CONTENT_ON_REMOVAL;

        int[] flagAttempts = new int[] {
            baseInteractive | FLAG_TRUSTED | FLAG_SHOULD_SHOW_SYSTEM_DECORATIONS,
            baseInteractive | FLAG_TRUSTED,
            baseInteractive,
            ownContent | DisplayManager.VIRTUAL_DISPLAY_FLAG_PRESENTATION,
            ownContent,
            0
        };

        StringBuilder errs = new StringBuilder();
        for (int flags : flagAttempts) {
            try {
                VirtualDisplay vd = dm.createVirtualDisplay(
                        "InkvoyHeadlessVD", w, h, dpi, reader.getSurface(), flags);
                if (vd != null && vd.getDisplay() != null && vd.getDisplay().getDisplayId() > 0) {
                    vdFlagsUsed = flags;
                    return vd;
                }
            } catch (Throwable e) {
                if (errs.length() > 0) errs.append(" | ");
                errs.append("flags=0x").append(Integer.toHexString(flags))
                    .append(":").append(e.getClass().getSimpleName())
                    .append("(").append(e.getMessage()).append(")");
            }
        }
        throw new IllegalStateException("createVirtualDisplay 全部组合均失败: " + errs);
    }

    private static void captureLatest(ImageReader reader) {
        Image image = null;
        try {
            image = reader.acquireLatestImage();
            if (image == null) return;
            Image.Plane[] planes = image.getPlanes();
            if (planes == null || planes.length == 0) return;
            ByteBuffer buffer = planes[0].getBuffer();
            int pixelStride = planes[0].getPixelStride();
            int rowStride = planes[0].getRowStride();
            int width = image.getWidth();
            int height = image.getHeight();
            int rowPadding = rowStride - pixelStride * width;

            Bitmap raw = Bitmap.createBitmap(
                    width + rowPadding / Math.max(1, pixelStride), height, Bitmap.Config.ARGB_8888);
            raw.copyPixelsFromBuffer(buffer);
            Bitmap cropped = (raw.getWidth() == width && raw.getHeight() == height)
                    ? raw
                    : Bitmap.createBitmap(raw, 0, 0, width, height);
            if (cropped != raw) raw.recycle();

            synchronized (FRAME_LOCK) {
                if (latestBitmap != null) latestBitmap.recycle();
                latestBitmap = cropped;
                latestFrameTime = System.currentTimeMillis();
            }
        } catch (Throwable ignored) {
        } finally {
            if (image != null) {
                try { image.close(); } catch (Throwable ignored) {}
            }
        }
    }

    private static void handleClient(Socket client, ImageReader reader) throws Exception {
        BufferedReader in = new BufferedReader(new InputStreamReader(client.getInputStream(), StandardCharsets.UTF_8));
        PrintWriter out = new PrintWriter(new OutputStreamWriter(client.getOutputStream(), StandardCharsets.UTF_8), true);
        String line = in.readLine();
        if (line == null) return;
        String trimmed = line.trim();

        if ("STATUS".equals(trimmed)) {
            JSONObject resp = new JSONObject()
                    .put("ok", true)
                    .put("displayId", vdDisplayId)
                    .put("width", vdWidth)
                    .put("height", vdHeight)
                    .put("dpi", vdDpi)
                    .put("flags", vdFlagsUsed)
                    .put("hasFrame", latestBitmap != null)
                    .put("lastFrameTime", latestFrameTime);
            out.println(resp.toString());
            return;
        }

        if ("QUIT".equals(trimmed)) {
            running = false;
            out.println("{\"ok\":true,\"stopped\":true}");
            return;
        }

        if ("SHOT_B64".equals(trimmed)) {
            captureLatest(reader);
            for (int i = 0; i < 15; i++) {
                synchronized (FRAME_LOCK) {
                    if (latestBitmap != null) break;
                }
                try { Thread.sleep(100L); } catch (InterruptedException ignored) {}
                captureLatest(reader);
            }
            Bitmap snap = null;
            synchronized (FRAME_LOCK) {
                if (latestBitmap != null) {
                    snap = latestBitmap.copy(Bitmap.Config.ARGB_8888, false);
                }
            }
            if (snap == null) {
                out.println(new JSONObject()
                        .put("ok", false)
                        .put("error", "虚拟副屏尚未产生渲染帧，请确认目标应用已启动且未处于休眠状态")
                        .toString());
                return;
            }
            try {
                java.io.ByteArrayOutputStream baos = new java.io.ByteArrayOutputStream();
                snap.compress(Bitmap.CompressFormat.PNG, 100, baos);
                byte[] pngBytes = baos.toByteArray();
                String b64 = android.util.Base64.encodeToString(pngBytes, android.util.Base64.NO_WRAP);
                out.println(new JSONObject()
                        .put("ok", true)
                        .put("bytes", pngBytes.length)
                        .put("width", snap.getWidth())
                        .put("height", snap.getHeight())
                        .put("base64", b64)
                        .toString());
            } finally {
                snap.recycle();
            }
            return;
        }

        if (trimmed.startsWith("SHOT ")) {
            String path = trimmed.substring(5).trim();
            captureLatest(reader);
            for (int i = 0; i < 12; i++) {
                synchronized (FRAME_LOCK) {
                    if (latestBitmap != null) break;
                }
                try { Thread.sleep(100L); } catch (InterruptedException ignored) {}
                captureLatest(reader);
            }
            Bitmap snap = null;
            synchronized (FRAME_LOCK) {
                if (latestBitmap != null) {
                    snap = latestBitmap.copy(Bitmap.Config.ARGB_8888, false);
                }
            }
            if (snap == null) {
                out.println(new JSONObject()
                        .put("ok", false)
                        .put("error", "虚拟副屏尚未产生渲染帧，请先启动目标应用后再截屏")
                        .toString());
                return;
            }
            try {
                File f = new File(path);
                File parent = f.getParentFile();
                if (parent != null && !parent.isDirectory()) parent.mkdirs();
                try (FileOutputStream fos = new FileOutputStream(f)) {
                    boolean isJpg = path.endsWith(".jpg") || path.endsWith(".jpeg");
                    snap.compress(isJpg ? Bitmap.CompressFormat.JPEG : Bitmap.CompressFormat.PNG,
                            isJpg ? 82 : 100, fos);
                }
                f.setReadable(true, false);
                out.println(new JSONObject()
                        .put("ok", true)
                        .put("path", f.getAbsolutePath())
                        .put("bytes", f.length())
                        .put("width", snap.getWidth())
                        .put("height", snap.getHeight())
                        .toString());
            } finally {
                snap.recycle();
            }
            return;
        }

        out.println("{\"ok\":false,\"error\":\"Unknown command\"}");
    }

    private static int parseInt(String s, int def) {
        try { return Integer.parseInt(s.trim()); } catch (Exception e) { return def; }
    }
}
