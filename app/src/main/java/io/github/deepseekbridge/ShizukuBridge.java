package io.github.deepseekbridge;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Binder;
import android.os.Bundle;
import android.os.IBinder;
import android.os.Parcel;
import android.os.ParcelFileDescriptor;
import android.os.RemoteException;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicInteger;

public final class ShizukuBridge {

    private static final String TAG = "InkvoyShizuku";
    private static final String SERVICE_DESCRIPTOR = "moe.shizuku.server.IShizukuService";
    private static final String APP_DESCRIPTOR = "moe.shizuku.server.IShizukuApplication";
    private static final String PROCESS_DESCRIPTOR = "moe.shizuku.server.IRemoteProcess";

    private static final int SERVER_API_VERSION = 13;

    // IShizukuService.aidl: IBinder.FIRST_CALL_TRANSACTION (1) + method id
    private static final int TX_GET_VERSION = IBinder.FIRST_CALL_TRANSACTION + 2;
    private static final int TX_GET_UID = IBinder.FIRST_CALL_TRANSACTION + 3;
    private static final int TX_NEW_PROCESS = IBinder.FIRST_CALL_TRANSACTION + 7;
    private static final int TX_GET_SELINUX_CONTEXT = IBinder.FIRST_CALL_TRANSACTION + 8;
    private static final int TX_ATTACH_APPLICATION_V11 = 14;
    private static final int TX_REQUEST_PERMISSION = IBinder.FIRST_CALL_TRANSACTION + 14;
    private static final int TX_CHECK_SELF_PERMISSION = IBinder.FIRST_CALL_TRANSACTION + 15;
    private static final int TX_SHOULD_SHOW_RATIONALE = IBinder.FIRST_CALL_TRANSACTION + 16;
    private static final int TX_ATTACH_APPLICATION_V13 = IBinder.FIRST_CALL_TRANSACTION + 17;

    // IShizukuApplication.aidl
    private static final int APP_TX_BIND_APPLICATION = IBinder.FIRST_CALL_TRANSACTION + 1;
    private static final int APP_TX_DISPATCH_PERMISSION_RESULT = IBinder.FIRST_CALL_TRANSACTION + 2;

    // IRemoteProcess.aidl (sequential from FIRST_CALL_TRANSACTION)
    private static final int PROC_TX_GET_OUTPUT_STREAM = IBinder.FIRST_CALL_TRANSACTION;
    private static final int PROC_TX_GET_INPUT_STREAM = IBinder.FIRST_CALL_TRANSACTION + 1;
    private static final int PROC_TX_GET_ERROR_STREAM = IBinder.FIRST_CALL_TRANSACTION + 2;
    private static final int PROC_TX_WAIT_FOR = IBinder.FIRST_CALL_TRANSACTION + 3;
    private static final int PROC_TX_EXIT_VALUE = IBinder.FIRST_CALL_TRANSACTION + 4;
    private static final int PROC_TX_DESTROY = IBinder.FIRST_CALL_TRANSACTION + 5;
    private static final int PROC_TX_WAIT_FOR_TIMEOUT = IBinder.FIRST_CALL_TRANSACTION + 7;

    private static final String ATTACH_API_VERSION = "shizuku:attach-api-version";
    private static final String ATTACH_PACKAGE_NAME = "shizuku:attach-package-name";
    private static final String REPLY_UID = "shizuku:attach-reply-uid";
    private static final String REPLY_VERSION = "shizuku:attach-reply-version";
    private static final String REPLY_PATCH_VERSION = "shizuku:attach-reply-patch-version";
    private static final String REPLY_SECONTEXT = "shizuku:attach-reply-secontext";
    private static final String REPLY_PERMISSION_GRANTED = "shizuku:attach-reply-permission-granted";
    private static final String REPLY_SHOULD_SHOW_RATIONALE = "shizuku:attach-reply-should-show-request-permission-rationale";
    private static final String PERMISSION_REPLY_ALLOWED = "shizuku:request-permission-reply-allowed";

    private static final AtomicInteger REQUEST_CODE_SEQ = new AtomicInteger(1001);

    private static volatile IBinder remoteBinder;
    private static volatile int serverUid = -1;
    private static volatile int serverVersion = -1;
    private static volatile int serverPatchVersion = -1;
    private static volatile String serverSeContext = "";
    private static volatile boolean permissionGranted = false;
    private static volatile boolean shouldShowRationale = false;
    private static volatile boolean binderReady = false;

    private static final Binder APP_BINDER = new Binder() {
        @Override
        protected boolean onTransact(int code, Parcel data, Parcel reply, int flags) throws RemoteException {
            if (code == INTERFACE_TRANSACTION) {
                if (reply != null) reply.writeString(APP_DESCRIPTOR);
                return true;
            }
            if (code == APP_TX_BIND_APPLICATION) {
                data.enforceInterface(APP_DESCRIPTOR);
                Bundle b = data.readInt() != 0 ? Bundle.CREATOR.createFromParcel(data) : null;
                if (b != null) {
                    serverUid = b.getInt(REPLY_UID, -1);
                    serverVersion = b.getInt(REPLY_VERSION, -1);
                    serverPatchVersion = b.getInt(REPLY_PATCH_VERSION, -1);
                    String sec = b.getString(REPLY_SECONTEXT);
                    serverSeContext = sec == null ? "" : sec;
                    permissionGranted = b.getBoolean(REPLY_PERMISSION_GRANTED, false);
                    shouldShowRationale = b.getBoolean(REPLY_SHOULD_SHOW_RATIONALE, false);
                }
                binderReady = true;
                Log.i(TAG, "bindApplication uid=" + serverUid + " ver=" + serverVersion + " granted=" + permissionGranted);
                return true;
            }
            if (code == APP_TX_DISPATCH_PERMISSION_RESULT) {
                data.enforceInterface(APP_DESCRIPTOR);
                int reqCode = data.readInt();
                Bundle b = data.readInt() != 0 ? Bundle.CREATOR.createFromParcel(data) : null;
                boolean allowed = b != null && b.getBoolean(PERMISSION_REPLY_ALLOWED, false);
                permissionGranted = allowed;
                Log.i(TAG, "dispatchRequestPermissionResult code=" + reqCode + " allowed=" + allowed);
                return true;
            }
            return super.onTransact(code, data, reply, flags);
        }
    };

    private static final IBinder.DeathRecipient DEATH_RECIPIENT = () -> {
        Log.w(TAG, "Shizuku binder died");
        resetState();
    };

    private ShizukuBridge() {}

    private static void resetState() {
        remoteBinder = null;
        binderReady = false;
        permissionGranted = false;
        serverUid = -1;
        serverVersion = -1;
        serverPatchVersion = -1;
        serverSeContext = "";
    }

    public static IBinder getBinder() {
        return remoteBinder;
    }

    public static boolean isBinderAlive() {
        IBinder b = remoteBinder;
        return b != null && b.pingBinder();
    }

    public static void onBinderReceived(IBinder binder, String packageName) {
        if (remoteBinder == binder) return;
        if (binder == null) {
            resetState();
            return;
        }
        if (remoteBinder != null) {
            try { remoteBinder.unlinkToDeath(DEATH_RECIPIENT, 0); } catch (Throwable ignored) {}
        }
        remoteBinder = binder;
        binderReady = false;
        permissionGranted = false;
        try {
            binder.linkToDeath(DEATH_RECIPIENT, 0);
        } catch (Throwable tr) {
            Log.w(TAG, "linkToDeath failed", tr);
        }
        try {
            if (!attachApplicationV13(binder, packageName)) {
                if (!attachApplicationV11(binder, packageName)) {
                    binderReady = true;
                }
            }
        } catch (Throwable tr) {
            Log.w(TAG, "attachApplication failed", tr);
            binderReady = true;
        }
    }

    private static boolean attachApplicationV13(IBinder binder, String packageName) throws RemoteException {
        Bundle args = new Bundle();
        args.putInt(ATTACH_API_VERSION, SERVER_API_VERSION);
        args.putString(ATTACH_PACKAGE_NAME, packageName);
        Parcel data = Parcel.obtain();
        Parcel reply = Parcel.obtain();
        try {
            data.writeInterfaceToken(SERVICE_DESCRIPTOR);
            data.writeStrongBinder(APP_BINDER);
            data.writeInt(1);
            args.writeToParcel(data, 0);
            boolean ok = binder.transact(TX_ATTACH_APPLICATION_V13, data, reply, 0);
            reply.readException();
            return ok;
        } finally {
            reply.recycle();
            data.recycle();
        }
    }

    private static boolean attachApplicationV11(IBinder binder, String packageName) throws RemoteException {
        Parcel data = Parcel.obtain();
        Parcel reply = Parcel.obtain();
        try {
            data.writeInterfaceToken(SERVICE_DESCRIPTOR);
            data.writeStrongBinder(APP_BINDER);
            data.writeString(packageName);
            boolean ok = binder.transact(TX_ATTACH_APPLICATION_V11, data, reply, 0);
            reply.readException();
            return ok;
        } finally {
            reply.recycle();
            data.recycle();
        }
    }

    public static boolean checkSelfPermission() {
        IBinder b = remoteBinder;
        if (b == null || !b.pingBinder()) {
            permissionGranted = false;
            return false;
        }
        if (permissionGranted) {
            return true;
        }
        Parcel data = Parcel.obtain();
        Parcel reply = Parcel.obtain();
        try {
            data.writeInterfaceToken(SERVICE_DESCRIPTOR);
            if (b.transact(TX_CHECK_SELF_PERMISSION, data, reply, 0)) {
                reply.readException();
                boolean granted = reply.readInt() != 0;
                permissionGranted = granted;
                return granted;
            }
        } catch (Throwable tr) {
            Log.w(TAG, "checkSelfPermission failed", tr);
        } finally {
            reply.recycle();
            data.recycle();
        }
        return permissionGranted;
    }

    public static int queryUid() {
        if (serverUid >= 0) return serverUid;
        IBinder b = remoteBinder;
        if (b == null || !b.pingBinder()) return -1;
        Parcel data = Parcel.obtain();
        Parcel reply = Parcel.obtain();
        try {
            data.writeInterfaceToken(SERVICE_DESCRIPTOR);
            if (b.transact(TX_GET_UID, data, reply, 0)) {
                reply.readException();
                serverUid = reply.readInt();
            }
        } catch (Throwable ignored) {
        } finally {
            reply.recycle();
            data.recycle();
        }
        return serverUid;
    }

    public static int queryVersion() {
        if (serverVersion >= 0) return serverVersion;
        IBinder b = remoteBinder;
        if (b == null || !b.pingBinder()) return -1;
        Parcel data = Parcel.obtain();
        Parcel reply = Parcel.obtain();
        try {
            data.writeInterfaceToken(SERVICE_DESCRIPTOR);
            if (b.transact(TX_GET_VERSION, data, reply, 0)) {
                reply.readException();
                serverVersion = reply.readInt();
            }
        } catch (Throwable ignored) {
        } finally {
            reply.recycle();
            data.recycle();
        }
        return serverVersion;
    }

    public static JSONObject requestPermission(Context context) throws JSONException {
        boolean installed = isShizukuInstalled(context);
        if (!installed) {
            return new JSONObject()
                    .put("ok", false)
                    .put("installed", false)
                    .put("binderAlive", false)
                    .put("granted", false)
                    .put("message", "未安装 Shizuku，请先安装并启动 Shizuku 应用");
        }
        IBinder b = remoteBinder;
        if (b == null || !b.pingBinder()) {
            return new JSONObject()
                    .put("ok", false)
                    .put("installed", true)
                    .put("binderAlive", false)
                    .put("granted", false)
                    .put("needStartService", true)
                    .put("message", "Shizuku 服务尚未连接到 Inkvoy：请先打开 Shizuku 确认服务运行中，然后完全重启一次 Inkvoy 再点「申请授权」");
        }
        if (checkSelfPermission()) {
            return new JSONObject()
                    .put("ok", true)
                    .put("installed", true)
                    .put("binderAlive", true)
                    .put("granted", true)
                    .put("uid", queryUid())
                    .put("message", "Shizuku 已完成授权，可直接执行系统级命令");
        }
        int reqCode = REQUEST_CODE_SEQ.getAndIncrement();
        Parcel data = Parcel.obtain();
        Parcel reply = Parcel.obtain();
        try {
            data.writeInterfaceToken(SERVICE_DESCRIPTOR);
            data.writeInt(reqCode);
            b.transact(TX_REQUEST_PERMISSION, data, reply, 0);
            reply.readException();
            return new JSONObject()
                    .put("ok", true)
                    .put("installed", true)
                    .put("binderAlive", true)
                    .put("granted", false)
                    .put("requested", true)
                    .put("requestCode", reqCode)
                    .put("message", "已唤起 Shizuku 授权弹窗，请点击「始终允许」");
        } catch (Throwable tr) {
            return new JSONObject()
                    .put("ok", false)
                    .put("installed", true)
                    .put("binderAlive", isBinderAlive())
                    .put("granted", false)
                    .put("message", "申请 Shizuku 授权失败：" + tr.getMessage());
        } finally {
            reply.recycle();
            data.recycle();
        }
    }

    public static boolean isShizukuInstalled(Context context) {
        try {
            context.getPackageManager().getPackageInfo("moe.shizuku.privileged.api", 0);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    public static JSONObject status(Context context, String rishPath) throws JSONException {
        boolean installed = false;
        String appVersion = "";
        try {
            PackageInfo pi = context.getPackageManager().getPackageInfo("moe.shizuku.privileged.api", 0);
            installed = true;
            appVersion = pi.versionName == null ? "" : pi.versionName;
        } catch (Exception ignored) {}

        boolean alive = isBinderAlive();
        boolean granted = alive && checkSelfPermission();
        int uid = alive ? queryUid() : -1;
        int apiVer = alive ? queryVersion() : -1;
        boolean rishFound = rishPath != null && !rishPath.isEmpty();
        boolean ready = granted || (installed && rishFound);
        String mode = granted ? "binder" : (rishFound ? "rish" : "none");
        String uidLabel = uid == 0 ? "Root (UID 0)" : (uid == 2000 ? "ADB Shell (UID 2000)" : (uid >= 0 ? "UID " + uid : ""));

        String notice;
        if (!installed) {
            notice = "未检测到 Shizuku 应用，请先安装并启动 Shizuku 服务";
        } else if (granted) {
            notice = "已通过 Shizuku 原生授权直连" + (uidLabel.isEmpty() ? "" : " · " + uidLabel)
                    + (apiVer > 0 ? " · API v" + apiVer : "") + "，无需配置 rish 文件";
        } else if (alive) {
            notice = "已连接 Shizuku 服务" + (apiVer > 0 ? " (API v" + apiVer + ")" : "") + "，点击下方「申请 Shizuku 授权」即可一键完成授权";
        } else if (rishFound) {
            notice = "已检测到 Shizuku (" + appVersion + ") 与备用 rish 桥接；启动 Shizuku 后重启 Inkvoy 可切换为原生一键授权";
        } else {
            notice = "已安装 Shizuku (" + appVersion + ")；请先在 Shizuku 中启动服务，然后返回点击「申请 Shizuku 授权」（若仍未连接，重启一次 Inkvoy 即可接收服务）";
        }

        return new JSONObject()
                .put("installed", installed)
                .put("version", appVersion)
                .put("binderAlive", alive)
                .put("granted", granted)
                .put("uid", uid)
                .put("uidLabel", uidLabel)
                .put("apiVersion", apiVer)
                .put("seContext", serverSeContext == null ? "" : serverSeContext)
                .put("rishFound", rishFound)
                .put("rishPath", rishPath == null ? "" : rishPath)
                .put("mode", mode)
                .put("ready", ready)
                .put("notice", notice);
    }

    public static JSONObject exec(String command, long timeoutMs) throws Exception {
        IBinder service = remoteBinder;
        if (service == null || !service.pingBinder()) {
            throw new IOException("Shizuku 服务未连接");
        }
        if (!checkSelfPermission()) {
            throw new IOException("尚未获得 Shizuku 授权，请先在「设置 → 系统权限与数据 → Shizuku」中点击「申请 Shizuku 授权」");
        }

        IBinder procBinder = newRemoteProcess(service, new String[]{"/system/bin/sh", "-c", command}, null, null);
        if (procBinder == null) {
            throw new IOException("Shizuku 创建远程进程失败");
        }

        // Close remote stdin so commands waiting for input exit cleanly
        ParcelFileDescriptor stdinPfd = getRemotePfd(procBinder, PROC_TX_GET_OUTPUT_STREAM);
        if (stdinPfd != null) {
            try { stdinPfd.close(); } catch (Throwable ignored) {}
        }

        ParcelFileDescriptor stdoutPfd = getRemotePfd(procBinder, PROC_TX_GET_INPUT_STREAM);
        ParcelFileDescriptor stderrPfd = getRemotePfd(procBinder, PROC_TX_GET_ERROR_STREAM);

        StringBuilder out = new StringBuilder();
        StringBuilder err = new StringBuilder();

        Thread tOut = new Thread(() -> readStream(stdoutPfd, out, 65536));
        Thread tErr = new Thread(() -> readStream(stderrPfd, err, 32768));
        tOut.start();
        tErr.start();

        boolean finished = waitForTimeout(procBinder, timeoutMs);
        if (!finished) {
            destroyRemoteProcess(procBinder);
            throw new IOException("Shizuku 命令执行超时");
        }
        tOut.join(1500);
        tErr.join(1500);

        int exitCode = getExitValue(procBinder);
        return new JSONObject()
                .put("ok", exitCode == 0)
                .put("exitCode", exitCode)
                .put("stdout", out.toString())
                .put("stderr", err.toString())
                .put("via", "shizuku-binder")
                .put("uid", queryUid());
    }

    private static IBinder newRemoteProcess(IBinder service, String[] cmd, String[] env, String dir) throws RemoteException {
        Parcel data = Parcel.obtain();
        Parcel reply = Parcel.obtain();
        try {
            data.writeInterfaceToken(SERVICE_DESCRIPTOR);
            data.writeStringArray(cmd);
            data.writeStringArray(env);
            data.writeString(dir);
            service.transact(TX_NEW_PROCESS, data, reply, 0);
            reply.readException();
            return reply.readStrongBinder();
        } finally {
            reply.recycle();
            data.recycle();
        }
    }

    private static ParcelFileDescriptor getRemotePfd(IBinder proc, int txCode) throws RemoteException {
        Parcel data = Parcel.obtain();
        Parcel reply = Parcel.obtain();
        try {
            data.writeInterfaceToken(PROCESS_DESCRIPTOR);
            proc.transact(txCode, data, reply, 0);
            reply.readException();
            if (reply.readInt() != 0) {
                return ParcelFileDescriptor.CREATOR.createFromParcel(reply);
            }
            return null;
        } finally {
            reply.recycle();
            data.recycle();
        }
    }

    private static boolean waitForTimeout(IBinder proc, long timeoutMs) throws RemoteException {
        Parcel data = Parcel.obtain();
        Parcel reply = Parcel.obtain();
        try {
            data.writeInterfaceToken(PROCESS_DESCRIPTOR);
            data.writeLong(timeoutMs);
            data.writeString("MILLISECONDS");
            if (proc.transact(PROC_TX_WAIT_FOR_TIMEOUT, data, reply, 0)) {
                reply.readException();
                return reply.readInt() != 0;
            }
        } catch (Throwable ignored) {
        } finally {
            reply.recycle();
            data.recycle();
        }
        // Fallback to blocking waitFor if waitForTimeout is unavailable
        Parcel d2 = Parcel.obtain();
        Parcel r2 = Parcel.obtain();
        try {
            d2.writeInterfaceToken(PROCESS_DESCRIPTOR);
            proc.transact(PROC_TX_WAIT_FOR, d2, r2, 0);
            r2.readException();
            r2.readInt();
            return true;
        } finally {
            r2.recycle();
            d2.recycle();
        }
    }

    private static int getExitValue(IBinder proc) {
        Parcel data = Parcel.obtain();
        Parcel reply = Parcel.obtain();
        try {
            data.writeInterfaceToken(PROCESS_DESCRIPTOR);
            proc.transact(PROC_TX_EXIT_VALUE, data, reply, 0);
            reply.readException();
            return reply.readInt();
        } catch (Throwable ignored) {
            return -1;
        } finally {
            reply.recycle();
            data.recycle();
        }
    }

    private static void destroyRemoteProcess(IBinder proc) {
        Parcel data = Parcel.obtain();
        Parcel reply = Parcel.obtain();
        try {
            data.writeInterfaceToken(PROCESS_DESCRIPTOR);
            proc.transact(PROC_TX_DESTROY, data, reply, 0);
            reply.readException();
        } catch (Throwable ignored) {
        } finally {
            reply.recycle();
            data.recycle();
        }
    }

    private static void readStream(ParcelFileDescriptor pfd, StringBuilder target, int maxLen) {
        if (pfd == null) return;
        try (ParcelFileDescriptor.AutoCloseInputStream is = new ParcelFileDescriptor.AutoCloseInputStream(pfd);
             BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            char[] buf = new char[2048];
            int n;
            while ((n = br.read(buf)) != -1 && target.length() < maxLen) {
                target.append(buf, 0, Math.min(n, maxLen - target.length()));
            }
        } catch (Throwable ignored) {}
    }
}
