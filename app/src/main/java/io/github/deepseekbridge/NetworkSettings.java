package io.github.deepseekbridge;

import android.content.*;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import org.json.*;
import java.net.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;

/**
 * Native network & split-routing proxy transport.
 * Supports system direct, SOCKS5 (with optional username/password & remote DNS via LocalSocksRelay),
 * and HTTP proxy. Supports split routing: AI requests stay on native direct network (aiDirect=true)
 * while built-in dev browser & terminal tools route through the SOCKS5/HTTP VPN proxy.
 */
public final class NetworkSettings {
    private static volatile Context application;
    private static volatile boolean webViewProxyApplied = false;
    private static final ExecutorService dnsWorkers = Executors.newFixedThreadPool(2, r -> {
        Thread t = new Thread(r, "studio-dns-check");
        t.setDaemon(true);
        return t;
    });

    static void install(Context context) {
        application = context.getApplicationContext();
        applyProxyState(application);
    }

    static SharedPreferences prefs(Context context) {
        Context c = context != null ? context : application;
        return c == null ? null : c.getSharedPreferences("studio-network", Context.MODE_PRIVATE);
    }

    static JSONObject config(Context context) throws JSONException {
        SharedPreferences p = prefs(context);
        String mode = p == null ? "system" : p.getString("mode", "system");
        String host = p == null ? "127.0.0.1" : p.getString("host", "127.0.0.1");
        int port = p == null ? 0 : p.getInt("port", 0);
        String user = p == null ? "" : p.getString("username", "");
        String pass = p == null ? "" : p.getString("password", "");
        boolean aiDirect = p == null || p.getBoolean("aiDirect", true);
        boolean browserProxy = p == null || p.getBoolean("browserProxy", true);
        return new JSONObject()
                .put("mode", mode)
                .put("host", host)
                .put("port", port)
                .put("username", user)
                .put("password", pass)
                .put("hasAuth", !user.isEmpty())
                .put("aiDirect", aiDirect)
                .put("browserProxy", browserProxy)
                .put("relayPort", LocalSocksRelay.currentPort())
                .put("webViewProxyApplied", webViewProxyApplied);
    }

    static JSONObject configure(Context context, JSONObject a) throws Exception {
        String mode = a.optString("mode", "system").trim();
        String host = a.optString("host", "127.0.0.1").trim();
        int port = a.optInt("port", 0);
        String username = a.optString("username", "").trim();
        String password = a.optString("password", "");
        boolean aiDirect = a.optBoolean("aiDirect", true);
        boolean browserProxy = a.optBoolean("browserProxy", true);

        if (!mode.equals("system") && !mode.equals("socks5") && !mode.equals("http_proxy")) {
            throw new IOException("不支持的代理协议模式");
        }
        if (!mode.equals("system")) {
            if (host.isEmpty() || host.length() > 253 || !host.matches("[a-zA-Z0-9._:\\[\\]-]+") || port < 1 || port > 65535) {
                throw new IOException("请填写正确的代理主机和端口（1-65535），不要填订阅链接");
            }
        }
        SharedPreferences p = context.getSharedPreferences("studio-network", Context.MODE_PRIVATE);
        boolean saved = p.edit()
                .putString("mode", mode)
                .putString("host", host)
                .putInt("port", port)
                .putString("username", username)
                .putString("password", password)
                .putBoolean("aiDirect", aiDirect)
                .putBoolean("browserProxy", browserProxy)
                .commit();
        if (!saved) throw new IOException("网络代理设置未能保存");
        install(context);
        return config(context);
    }

    static synchronized void applyProxyState(Context context) {
        SharedPreferences p = prefs(context);
        if (p == null) {
            LocalSocksRelay.stop();
            webViewProxyApplied = false;
            return;
        }
        String mode = p.getString("mode", "system");
        String host = p.getString("host", "127.0.0.1");
        int port = p.getInt("port", 0);
        String user = p.getString("username", "");
        String pass = p.getString("password", "");
        boolean aiDirect = p.getBoolean("aiDirect", true);
        boolean browserProxy = p.getBoolean("browserProxy", true);

        if ("socks5".equals(mode) && port > 0 && !host.isEmpty()) {
            try {
                int relayPort = LocalSocksRelay.ensureStarted(host, port, user, pass);
                if (browserProxy) {
                    webViewProxyApplied = applyWebViewProxy("http://127.0.0.1:" + relayPort, aiDirect);
                } else {
                    clearWebViewProxy();
                    webViewProxyApplied = false;
                }
            } catch (Exception ignored) {
                webViewProxyApplied = false;
            }
        } else if ("http_proxy".equals(mode) && port > 0 && !host.isEmpty()) {
            LocalSocksRelay.stop();
            if (browserProxy) {
                webViewProxyApplied = applyWebViewProxy("http://" + host + ":" + port, aiDirect);
            } else {
                clearWebViewProxy();
                webViewProxyApplied = false;
            }
        } else {
            LocalSocksRelay.stop();
            clearWebViewProxy();
            webViewProxyApplied = false;
        }
    }

    /**
     * Attempts to configure Android Chromium WebView proxy via support_lib_boundary reflection
     * so built-in ComputerBrowser gets full GET/POST/WebSocket proxy tunneling while bypassing
     * localhost and mainland AI domains (DeepSeek). Falls back gracefully if unavailable.
     */
    private static boolean applyWebViewProxy(String proxyRule, boolean aiDirect) {
        try {
            Class<?> factoryCls = Class.forName("android.webkit.WebViewFactory");
            java.lang.reflect.Method getProvider = factoryCls.getDeclaredMethod("getProvider");
            getProvider.setAccessible(true);
            Object provider = getProvider.invoke(null);
            if (provider == null) return false;
            java.lang.reflect.Method getStatics = provider.getClass().getMethod("getStatics");
            Object statics = getStatics.invoke(provider);
            if (statics == null) return false;

            List<String> bypass = new ArrayList<>();
            bypass.add("localhost");
            bypass.add("127.0.0.1");
            bypass.add("[::1]");
            bypass.add("*.local");
            if (aiDirect) {
                bypass.add("*.deepseek.com");
                bypass.add("chat.deepseek.com");
                bypass.add("api.deepseek.com");
                bypass.add("59.110.5.166");
            }
            String[][] rules = new String[][]{new String[]{"*", proxyRule}};
            String[] bypassArr = bypass.toArray(new String[0]);

            // Try Chromium WebViewProxyController boundary if present
            for (java.lang.reflect.Method m : provider.getClass().getMethods()) {
                if ("setProxyOverride".equals(m.getName()) && m.getParameterTypes().length >= 2) {
                    m.invoke(provider, rules, bypassArr);
                    return true;
                }
            }
            return false;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static void clearWebViewProxy() {
        try {
            Class<?> factoryCls = Class.forName("android.webkit.WebViewFactory");
            java.lang.reflect.Method getProvider = factoryCls.getDeclaredMethod("getProvider");
            getProvider.setAccessible(true);
            Object provider = getProvider.invoke(null);
            if (provider == null) return;
            for (java.lang.reflect.Method m : provider.getClass().getMethods()) {
                if ("clearProxyOverride".equals(m.getName()) && m.getParameterTypes().length == 0) {
                    m.invoke(provider);
                    return;
                }
            }
        } catch (Throwable ignored) {}
    }

    static boolean isLocalHost(String host) {
        if (host == null) return true;
        String h = host.toLowerCase(Locale.ROOT);
        return h.equals("127.0.0.1") || h.equals("localhost") || h.equals("[::1]") || h.equals("::1");
    }

    /** True when ComputerBrowser should route requests via Java SOCKS5/HTTP fallback. */
    static boolean shouldInterceptBrowserWithProxy(String rawUrl) {
        if (webViewProxyApplied) return false;
        SharedPreferences p = prefs(application);
        if (p == null) return false;
        String mode = p.getString("mode", "system");
        if ("system".equals(mode) || !p.getBoolean("browserProxy", true)) return false;
        if (p.getInt("port", 0) <= 0) return false;
        try {
            URL u = new URL(rawUrl);
            if (!"http".equalsIgnoreCase(u.getProtocol()) && !"https".equalsIgnoreCase(u.getProtocol())) return false;
            if (isLocalHost(u.getHost())) return false;
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /** Opens a connection for AI model/provider requests: respects aiDirect (default true = native direct). */
    static HttpURLConnection openForAi(URL url) throws IOException {
        return openInternal(url, application, true);
    }

    /** Opens a connection for non-AI traffic (dev browser, tools, downloads): uses configured proxy when active. */
    static HttpURLConnection openViaProxy(URL url) throws IOException {
        return openInternal(url, application, false);
    }

    static HttpURLConnection open(URL url) throws IOException {
        return openInternal(url, application, false);
    }

    static HttpURLConnection open(URL url, Context context) throws IOException {
        return openInternal(url, context, false);
    }

    private static HttpURLConnection openInternal(URL url, Context context, boolean isAiRequest) throws IOException {
        if (!url.getProtocol().equals("https") && !url.getProtocol().equals("http")) {
            throw new IOException("网络请求仅支持 HTTP/HTTPS");
        }
        if (isLocalHost(url.getHost())) {
            return (HttpURLConnection) url.openConnection(Proxy.NO_PROXY);
        }
        SharedPreferences p = prefs(context);
        if (p == null) return (HttpURLConnection) url.openConnection();

        String mode = p.getString("mode", "system");
        boolean aiDirect = p.getBoolean("aiDirect", true);
        if (isAiRequest && aiDirect) {
            // AI requests stay on native direct network to avoid VPN timeout
            return (HttpURLConnection) url.openConnection(Proxy.NO_PROXY);
        }
        String host = p.getString("host", "127.0.0.1");
        int port = p.getInt("port", 0);
        if ("socks5".equals(mode) && port > 0 && !host.isEmpty()) {
            int relayPort = LocalSocksRelay.currentPort();
            if (relayPort <= 0) {
                try {
                    relayPort = LocalSocksRelay.ensureStarted(host, port, p.getString("username", ""), p.getString("password", ""));
                } catch (IOException ignored) {}
            }
            if (relayPort > 0) {
                return (HttpURLConnection) url.openConnection(new Proxy(Proxy.Type.HTTP, new InetSocketAddress("127.0.0.1", relayPort)));
            }
            return (HttpURLConnection) url.openConnection(new Proxy(Proxy.Type.SOCKS, InetSocketAddress.createUnresolved(host, port)));
        }
        if ("http_proxy".equals(mode) && port > 0 && !host.isEmpty()) {
            return (HttpURLConnection) url.openConnection(new Proxy(Proxy.Type.HTTP, InetSocketAddress.createUnresolved(host, port)));
        }
        return (HttpURLConnection) url.openConnection();
    }

    /** Returns proxy env exports for HostToolchain env.sh when browserProxy is enabled. */
    static Map<String, String> getTerminalProxyEnv(Context context) {
        Map<String, String> env = new LinkedHashMap<>();
        SharedPreferences p = prefs(context);
        if (p == null) return env;
        String mode = p.getString("mode", "system");
        boolean browserProxy = p.getBoolean("browserProxy", true);
        if ("system".equals(mode) || !browserProxy) return env;

        String host = p.getString("host", "127.0.0.1");
        int port = p.getInt("port", 0);
        if (port <= 0 || host.isEmpty()) return env;

        String noProxy = "127.0.0.1,localhost,::1,api.deepseek.com,chat.deepseek.com,59.110.5.166";
        if ("socks5".equals(mode)) {
            String user = p.getString("username", "");
            String pass = p.getString("password", "");
            int relayPort = LocalSocksRelay.currentPort();
            if (relayPort <= 0) {
                try { relayPort = LocalSocksRelay.ensureStarted(host, port, user, pass); } catch (Exception ignored) {}
            }
            String auth = (!user.isEmpty()) ? (encodeUrlPart(user) + ":" + encodeUrlPart(pass) + "@") : "";
            String socksUrl = "socks5h://" + auth + host + ":" + port;
            String httpUrl = relayPort > 0 ? ("http://127.0.0.1:" + relayPort) : socksUrl;
            env.put("HTTP_PROXY", httpUrl);
            env.put("HTTPS_PROXY", httpUrl);
            env.put("http_proxy", httpUrl);
            env.put("https_proxy", httpUrl);
            env.put("ALL_PROXY", socksUrl);
            env.put("all_proxy", socksUrl);
            env.put("NO_PROXY", noProxy);
            env.put("no_proxy", noProxy);
        } else if ("http_proxy".equals(mode)) {
            String httpUrl = "http://" + host + ":" + port;
            env.put("HTTP_PROXY", httpUrl);
            env.put("HTTPS_PROXY", httpUrl);
            env.put("http_proxy", httpUrl);
            env.put("https_proxy", httpUrl);
            env.put("NO_PROXY", noProxy);
            env.put("no_proxy", noProxy);
        }
        return env;
    }

    private static String encodeUrlPart(String s) {
        try { return URLEncoder.encode(s, "UTF-8"); } catch (Exception e) { return s; }
    }

    static JSONObject diagnose(Context context) throws Exception {
        if (context == null) context = application;
        JSONObject settings = config(context);
        String mode = settings.optString("mode", "system");
        String host = settings.optString("host", "127.0.0.1");
        int port = settings.optInt("port", 0);
        String user = settings.optString("username", "");
        String pass = settings.optString("password", "");

        JSONObject aiProbe = probeDirect(new URL("https://api.deepseek.com/"));
        JSONObject proxyProbe = new JSONObject();

        if ("socks5".equals(mode) && port > 0) {
            long start = System.currentTimeMillis();
            try (Socket s = LocalSocksRelay.openSocks5(host, port, user, pass, "github.com", 443, 5000)) {
                proxyProbe.put("reachable", true)
                        .put("elapsedMs", System.currentTimeMillis() - start)
                        .put("message", "SOCKS5 握手并穿透 github.com:443 成功");
            } catch (Exception e) {
                proxyProbe.put("reachable", false)
                        .put("elapsedMs", System.currentTimeMillis() - start)
                        .put("message", e.getMessage() != null ? e.getMessage() : "SOCKS5 连接失败");
            }
        } else if ("http_proxy".equals(mode) && port > 0) {
            proxyProbe = probeViaProxy(new URL("https://github.com/"), context);
        } else {
            proxyProbe.put("reachable", true).put("elapsedMs", 0).put("message", "当前为系统直连模式");
        }

        boolean vpn = false;
        if (context != null) {
            try {
                ConnectivityManager c = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
                NetworkCapabilities n = c.getNetworkCapabilities(c.getActiveNetwork());
                vpn = n != null && n.hasTransport(NetworkCapabilities.TRANSPORT_VPN);
            } catch (Exception ignored) {}
        }

        boolean ok = proxyProbe.optBoolean("reachable", false);
        String summary;
        if ("system".equals(mode)) {
            summary = "当前未启用应用内代理；直连测试：" + (aiProbe.optBoolean("reachable") ? "正常 (" + aiProbe.optLong("elapsedMs") + "ms)" : "异常");
        } else if (ok) {
            summary = "代理连通 (" + proxyProbe.optLong("elapsedMs") + "ms) · AI 原生直连"
                    + (aiProbe.optBoolean("reachable") ? "正常 (" + aiProbe.optLong("elapsedMs") + "ms)" : "偏慢");
        } else {
            summary = "代理连接失败：" + proxyProbe.optString("message", "请检查主机/端口/认证");
        }

        return new JSONObject()
                .put("ok", ok)
                .put("mode", mode)
                .put("aiDirect", settings.optBoolean("aiDirect", true))
                .put("browserProxy", settings.optBoolean("browserProxy", true))
                .put("relayPort", LocalSocksRelay.currentPort())
                .put("vpnActiveForApplication", vpn)
                .put("aiProbe", aiProbe)
                .put("proxyProbe", proxyProbe)
                .put("message", summary);
    }

    private static JSONObject probeDirect(URL url) throws JSONException {
        long start = System.currentTimeMillis();
        HttpURLConnection c = null;
        JSONObject result = new JSONObject();
        try {
            c = (HttpURLConnection) url.openConnection(Proxy.NO_PROXY);
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(4500);
            c.setReadTimeout(4500);
            c.setRequestMethod("HEAD");
            int status = c.getResponseCode();
            result.put("reachable", status > 0).put("httpStatus", status);
        } catch (Exception e) {
            result.put("reachable", false).put("message", e.getMessage() != null ? e.getMessage() : "直连失败");
        } finally {
            if (c != null) c.disconnect();
        }
        return result.put("elapsedMs", System.currentTimeMillis() - start);
    }

    private static JSONObject probeViaProxy(URL url, Context context) throws JSONException {
        long start = System.currentTimeMillis();
        HttpURLConnection c = null;
        JSONObject result = new JSONObject();
        try {
            c = openInternal(url, context, false);
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(5000);
            c.setReadTimeout(5000);
            c.setRequestMethod("HEAD");
            int status = c.getResponseCode();
            result.put("reachable", status > 0).put("httpStatus", status);
        } catch (Exception e) {
            result.put("reachable", false).put("message", e.getMessage() != null ? e.getMessage() : "代理连接失败");
        } finally {
            if (c != null) c.disconnect();
        }
        return result.put("elapsedMs", System.currentTimeMillis() - start);
    }
}
