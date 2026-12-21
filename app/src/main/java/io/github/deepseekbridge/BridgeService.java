package io.github.deepseekbridge;

import android.app.*;
import android.content.*;
import android.os.*;

public class BridgeService extends Service {
    public static final String ACTION_STOP_TASK = "io.github.deepseekbridge.ACTION_STOP_TASK";
    private static final String CHANNEL_BRIDGE = "local-bridge";
    private static final String CHANNEL_ALERTS = "inkvoy-alerts";
    private static final int NOTIF_ID_ONGOING = 8787;
    private static final int NOTIF_ID_ALERT = 8788;

    public BridgeRuntime runtime;
    public String startupFailure="";
    public final class LocalBinder extends Binder { public BridgeService service() { return BridgeService.this; } }
    private final LocalBinder binder = new LocalBinder();
    protected BridgeRuntime createRuntime(){return new BridgeRuntime(this);}

    @Override public void onCreate() {
        super.onCreate();
        try{promote();runtime=createRuntime();}
        catch(Throwable error){startupFailure=CrashDiagnostics.record(this,"service initialization",error);}
    }

    private void ensureChannels(NotificationManager notifications) {
        notifications.createNotificationChannel(new NotificationChannel(CHANNEL_BRIDGE, "本机 API 桥与任务进度", NotificationManager.IMPORTANCE_LOW));
        notifications.createNotificationChannel(new NotificationChannel(CHANNEL_ALERTS, "任务完成与待确认提醒", NotificationManager.IMPORTANCE_DEFAULT));
    }

    private PendingIntent openAppIntent() {
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private void promote() {
        NotificationManager notifications = getSystemService(NotificationManager.class);
        ensureChannels(notifications);
        Notification notification = new Notification.Builder(this, CHANNEL_BRIDGE)
            .setSmallIcon(android.R.drawable.stat_notify_sync).setContentTitle("Inkvoy")
            .setContentText("本机接口 127.0.0.1:8787 · 点击查看网页与状态")
            .setContentIntent(openAppIntent()).setOngoing(true).build();
        startForeground(NOTIF_ID_ONGOING, notification);
    }

    public void updateTaskNotification(String title, String detail, boolean running) {
        try {
            NotificationManager notifications = getSystemService(NotificationManager.class);
            if (notifications == null) return;
            ensureChannels(notifications);
            String safeTitle = (title != null && !title.trim().isEmpty()) ? title.trim() : "Inkvoy";
            String safeDetail = (detail != null && !detail.trim().isEmpty()) ? detail.trim() : "本机接口 127.0.0.1:8787 · 点击查看网页与状态";
            Notification.Builder builder = new Notification.Builder(this, CHANNEL_BRIDGE)
                .setSmallIcon(android.R.drawable.stat_notify_sync)
                .setContentTitle(safeTitle)
                .setContentText(safeDetail)
                .setContentIntent(openAppIntent())
                .setOnlyAlertOnce(true)
                .setOngoing(true);
            if (running) {
                Intent stopIntent = new Intent(this, BridgeService.class).setAction(ACTION_STOP_TASK);
                PendingIntent stopPending = PendingIntent.getService(this, 1, stopIntent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                builder.addAction(new Notification.Action.Builder(android.R.drawable.ic_menu_close_clear_cancel, "停止任务", stopPending).build());
            }
            notifications.notify(NOTIF_ID_ONGOING, builder.build());
        } catch (Throwable ignored) {}
    }

    public void notifyAlert(String title, String body) {
        try {
            NotificationManager notifications = getSystemService(NotificationManager.class);
            if (notifications == null) return;
            ensureChannels(notifications);
            String safeTitle = (title != null && !title.trim().isEmpty()) ? title.trim() : "Inkvoy 任务提醒";
            String safeBody = (body != null && !body.trim().isEmpty()) ? body.trim() : "点击返回应用查看详情";
            Notification alert = new Notification.Builder(this, CHANNEL_ALERTS)
                .setSmallIcon(android.R.drawable.stat_notify_chat)
                .setContentTitle(safeTitle)
                .setContentText(safeBody)
                .setContentIntent(openAppIntent())
                .setAutoCancel(true)
                .build();
            notifications.notify(NOTIF_ID_ALERT, alert);
        } catch (Throwable ignored) {}
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (runtime == null) return START_NOT_STICKY;
        if (intent != null && ACTION_STOP_TASK.equals(intent.getAction())) {
            new Handler(Looper.getMainLooper()).post(() -> {
                if (runtime != null && runtime.engine != null) {
                    runtime.engine.evaluateJavascript("window.AndroidEngine&&AndroidEngine.cancelAll()", null);
                }
            });
            updateTaskNotification("Inkvoy", "正在停止当前任务…", false);
            return START_NOT_STICKY;
        }
        runtime.start();
        return START_NOT_STICKY;
    }

    public void stopBridge() { if(runtime!=null)runtime.stop(); stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(); }
    @Override public IBinder onBind(Intent intent) { return binder; }
    @Override public void onDestroy() { if(runtime!=null)runtime.destroy(); super.onDestroy(); }
}
