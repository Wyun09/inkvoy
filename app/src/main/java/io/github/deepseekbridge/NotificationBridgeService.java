package io.github.deepseekbridge;

import android.app.Notification;
import android.content.ComponentName;
import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * System notification listener bridge for Phone-Use OTP auto-fill and event inspection.
 * Only buffers recent notifications in memory while explicitly enabled by the user in Android Settings.
 */
public class NotificationBridgeService extends NotificationListenerService {
    private static final int MAX_BUFFER = 60;
    private static final Deque<JSONObject> BUFFER = new ArrayDeque<>();
    private static volatile NotificationBridgeService instance;

    private static final Pattern OTP_HINT = Pattern.compile(
            "(验证码|校验码|动态码|确认码|安全码|短信码|口令|verification|verify|passcode|one[- ]?time|\\botp\\b|\\bcode\\b|\\bpin\\b)",
            Pattern.CASE_INSENSITIVE
    );
    private static final Pattern OTP_DIGITS = Pattern.compile("(?<![0-9A-Za-z])([0-9]{4,8})(?![0-9A-Za-z])");

    @Override
    public void onListenerConnected() {
        super.onListenerConnected();
        instance = this;
        try {
            StatusBarNotification[] active = getActiveNotifications();
            if (active != null) {
                for (StatusBarNotification sbn : active) {
                    record(sbn);
                }
            }
        } catch (Throwable ignored) {}
    }

    @Override
    public void onListenerDisconnected() {
        if (instance == this) instance = null;
        super.onListenerDisconnected();
    }

    @Override
    public void onDestroy() {
        if (instance == this) instance = null;
        super.onDestroy();
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null) return;
        record(sbn);
    }

    private void record(StatusBarNotification sbn) {
        try {
            String pkg = sbn.getPackageName();
            if (pkg == null || pkg.isEmpty() || pkg.equals(getPackageName())) return;
            Notification n = sbn.getNotification();
            if (n == null || n.extras == null) return;
            Bundle extras = n.extras;
            String title = safeStr(extras.getCharSequence(Notification.EXTRA_TITLE), 240);
            String bigText = safeStr(extras.getCharSequence(Notification.EXTRA_BIG_TEXT), 1200);
            String text = safeStr(extras.getCharSequence(Notification.EXTRA_TEXT), 800);
            String body = !bigText.isEmpty() ? bigText : text;
            String subText = safeStr(extras.getCharSequence(Notification.EXTRA_SUB_TEXT), 200);
            if (title.isEmpty() && body.isEmpty()) return;

            String appName = resolveAppName(this, pkg);
            String otp = extractOtp(title, body);
            long postedAt = sbn.getPostTime() > 0 ? sbn.getPostTime() : System.currentTimeMillis();

            JSONObject item = new JSONObject()
                    .put("key", safeStr(sbn.getKey(), 200))
                    .put("package", pkg)
                    .put("appName", appName)
                    .put("title", title)
                    .put("text", body)
                    .put("subText", subText)
                    .put("postedAt", postedAt)
                    .put("otp", otp);

            synchronized (BUFFER) {
                // Deduplicate identical recent notification key + body
                JSONObject first = BUFFER.peekFirst();
                if (first != null
                        && first.optString("package").equals(pkg)
                        && first.optString("title").equals(title)
                        && first.optString("text").equals(body)) {
                    return;
                }
                BUFFER.addFirst(item);
                while (BUFFER.size() > MAX_BUFFER) {
                    BUFFER.removeLast();
                }
            }
        } catch (Throwable ignored) {}
    }

    private static String resolveAppName(Context c, String pkg) {
        try {
            PackageManager pm = c.getPackageManager();
            ApplicationInfo info = pm.getApplicationInfo(pkg, 0);
            CharSequence label = pm.getApplicationLabel(info);
            return label != null ? label.toString() : pkg;
        } catch (Throwable ignored) {
            return pkg;
        }
    }

    private static String safeStr(CharSequence cs, int maxLen) {
        if (cs == null) return "";
        String s = cs.toString().trim();
        return s.length() > maxLen ? s.substring(0, maxLen) : s;
    }

    static String extractOtp(String title, String body) {
        String combined = (title == null ? "" : title) + "\n" + (body == null ? "" : body);
        if (!OTP_HINT.matcher(combined).find()) return "";
        Matcher m = OTP_DIGITS.matcher(combined);
        String fallback = "";
        while (m.find()) {
            String candidate = m.group(1);
            if (candidate == null) continue;
            // Skip obvious years like 2024-2035 unless 6 digits
            if (candidate.length() == 4 && candidate.startsWith("20")) continue;
            if (candidate.length() == 6) return candidate;
            if (fallback.isEmpty()) fallback = candidate;
        }
        return fallback;
    }

    static boolean isEnabled(Context c) {
        try {
            String flat = Settings.Secure.getString(c.getContentResolver(), "enabled_notification_listeners");
            if (flat == null || flat.isEmpty()) return false;
            ComponentName target = new ComponentName(c, NotificationBridgeService.class);
            for (String entry : flat.split(":")) {
                ComponentName cn = ComponentName.unflattenFromString(entry);
                if (target.equals(cn)) return true;
            }
        } catch (Throwable ignored) {}
        return false;
    }

    static JSONObject status(Context c) throws JSONException {
        boolean enabled = isEnabled(c);
        boolean connected = instance != null;
        int count;
        String latestOtpCode = "";
        long latestOtpAt = 0;
        synchronized (BUFFER) {
            count = BUFFER.size();
            for (JSONObject item : BUFFER) {
                String otp = item.optString("otp");
                if (!otp.isEmpty()) {
                    latestOtpCode = otp;
                    latestOtpAt = item.optLong("postedAt", 0);
                    break;
                }
            }
        }
        return new JSONObject()
                .put("ok", true)
                .put("enabled", enabled || connected)
                .put("connected", connected)
                .put("bufferedCount", count)
                .put("latestOtp", latestOtpCode)
                .put("latestOtpAt", latestOtpAt)
                .put("notice", connected
                        ? "系统通知流已连接，可读取最新验证码与通知"
                        : enabled
                            ? "已授权，正在等待系统绑定通知服务"
                            : "尚未开启通知使用权，请在系统设置中允许 Inkvoy 读取通知");
    }

    static JSONObject list(Context c, String pkgFilter, String query, int limit) throws JSONException {
        int max = Math.max(1, Math.min(40, limit <= 0 ? 15 : limit));
        String pkgLow = pkgFilter == null ? "" : pkgFilter.trim().toLowerCase(Locale.ROOT);
        String qLow = query == null ? "" : query.trim().toLowerCase(Locale.ROOT);
        List<JSONObject> matched = new ArrayList<>();
        synchronized (BUFFER) {
            for (JSONObject item : BUFFER) {
                if (!pkgLow.isEmpty() && !item.optString("package").toLowerCase(Locale.ROOT).contains(pkgLow)
                        && !item.optString("appName").toLowerCase(Locale.ROOT).contains(pkgLow)) {
                    continue;
                }
                if (!qLow.isEmpty()) {
                    String hay = (item.optString("title") + " " + item.optString("text") + " " + item.optString("appName")).toLowerCase(Locale.ROOT);
                    if (!hay.contains(qLow)) continue;
                }
                matched.add(new JSONObject(item.toString()));
                if (matched.size() >= max) break;
            }
        }
        JSONArray arr = new JSONArray();
        for (JSONObject item : matched) arr.put(item);
        return new JSONObject()
                .put("ok", true)
                .put("connected", instance != null)
                .put("enabled", isEnabled(c) || instance != null)
                .put("count", arr.length())
                .put("notifications", arr);
    }

    static JSONObject latestOtp(Context c, int maxAgeSeconds) throws JSONException {
        int window = Math.max(10, Math.min(3600, maxAgeSeconds <= 0 ? 300 : maxAgeSeconds));
        long now = System.currentTimeMillis();
        JSONObject hit = null;
        synchronized (BUFFER) {
            for (JSONObject item : BUFFER) {
                String otp = item.optString("otp");
                if (otp.isEmpty()) continue;
                long ageSec = Math.max(0, (now - item.optLong("postedAt", now)) / 1000L);
                if (ageSec <= window) {
                    hit = new JSONObject(item.toString()).put("ageSeconds", ageSec);
                    break;
                }
            }
        }
        if (hit == null) {
            return new JSONObject()
                    .put("ok", true)
                    .put("found", false)
                    .put("connected", instance != null)
                    .put("enabled", isEnabled(c) || instance != null)
                    .put("notice", instance == null
                            ? "系统通知监听尚未开启，请先在设置中授权 Inkvoy 读取通知"
                            : "最近 " + window + " 秒内未捕获到验证码通知");
        }
        return new JSONObject()
                .put("ok", true)
                .put("found", true)
                .put("code", hit.optString("otp"))
                .put("package", hit.optString("package"))
                .put("appName", hit.optString("appName"))
                .put("title", hit.optString("title"))
                .put("text", hit.optString("text"))
                .put("ageSeconds", hit.optLong("ageSeconds"))
                .put("postedAt", hit.optLong("postedAt"));
    }

    static JSONObject tool(Context c, JSONObject args) throws JSONException {
        String action = args.optString("action", "status");
        if ("list".equals(action)) {
            return list(c, args.optString("package", ""), args.optString("query", ""), args.optInt("limit", 15));
        }
        if ("latest_otp".equals(action)) {
            return latestOtp(c, args.optInt("max_age_seconds", 300));
        }
        return status(c);
    }
}
