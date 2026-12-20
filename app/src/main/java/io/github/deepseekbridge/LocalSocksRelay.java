package io.github.deepseekbridge;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;

/**
 * Lightweight in-process HTTP/HTTPS CONNECT -> SOCKS5 (RFC 1928 / RFC 1929) local relay.
 * Listens strictly on 127.0.0.1:<ephemeralPort> so WebView and terminal tools (curl/git/npm/pip)
 * can tunnel through a SOCKS5 VPN with remote DNS resolution (ATYP=0x03) and optional auth.
 */
final class LocalSocksRelay {
    private static volatile LocalSocksRelay instance;
    private static final ExecutorService WORKERS = Executors.newCachedThreadPool(r -> {
        Thread t = new Thread(r, "inkvoy-socks-relay");
        t.setDaemon(true);
        return t;
    });

    private final String socksHost;
    private final int socksPort;
    private final String username;
    private final String password;
    private final ServerSocket server;
    private volatile boolean running = true;

    private LocalSocksRelay(String socksHost, int socksPort, String username, String password) throws IOException {
        this.socksHost = socksHost;
        this.socksPort = socksPort;
        this.username = username == null ? "" : username;
        this.password = password == null ? "" : password;
        this.server = new ServerSocket();
        this.server.setReuseAddress(true);
        this.server.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), 0));
        WORKERS.submit(this::acceptLoop);
    }

    static synchronized int ensureStarted(String host, int port, String user, String pass) throws IOException {
        String u = user == null ? "" : user;
        String p = pass == null ? "" : pass;
        if (instance != null && instance.running
                && instance.socksHost.equals(host)
                && instance.socksPort == port
                && instance.username.equals(u)
                && instance.password.equals(p)) {
            return instance.server.getLocalPort();
        }
        stop();
        instance = new LocalSocksRelay(host, port, u, p);
        return instance.server.getLocalPort();
    }

    static synchronized int currentPort() {
        return (instance != null && instance.running && !instance.server.isClosed())
                ? instance.server.getLocalPort() : 0;
    }

    static synchronized void stop() {
        if (instance != null) {
            instance.running = false;
            try { instance.server.close(); } catch (Exception ignored) {}
            instance = null;
        }
    }

    private void acceptLoop() {
        while (running && !server.isClosed()) {
            try {
                Socket client = server.accept();
                WORKERS.submit(() -> handleClient(client));
            } catch (IOException e) {
                if (!running) break;
            }
        }
    }

    private void handleClient(Socket client) {
        Socket upstream = null;
        try {
            client.setSoTimeout(30000);
            InputStream cin = new BufferedInputStream(client.getInputStream());
            OutputStream cout = client.getOutputStream();

            String requestLine = readLine(cin);
            if (requestLine == null || requestLine.isEmpty()) return;
            String[] parts = requestLine.split(" ");
            if (parts.length < 3) return;
            String method = parts[0];
            String target = parts[1];
            String version = parts[2];

            StringBuilder headers = new StringBuilder();
            String line;
            while ((line = readLine(cin)) != null && !line.isEmpty()) {
                if (!line.toLowerCase().startsWith("proxy-connection:")) {
                    headers.append(line).append("\r\n");
                }
            }

            if ("CONNECT".equalsIgnoreCase(method)) {
                String host = target;
                int port = 443;
                int colon = target.lastIndexOf(':');
                if (colon > 0) {
                    host = target.substring(0, colon);
                    port = Integer.parseInt(target.substring(colon + 1));
                }
                if (host.startsWith("[") && host.endsWith("]")) host = host.substring(1, host.length() - 1);
                upstream = openSocks5(host, port, 12000);
                cout.write((version + " 200 Connection Established\r\n\r\n").getBytes(StandardCharsets.ISO_8859_1));
                cout.flush();
                client.setSoTimeout(0);
                upstream.setSoTimeout(0);
                pipeBidirectional(client, cin, cout, upstream);
            } else {
                URI uri = URI.create(target);
                String host = uri.getHost();
                int port = uri.getPort() > 0 ? uri.getPort() : ("https".equalsIgnoreCase(uri.getScheme()) ? 443 : 80);
                String path = uri.getRawPath();
                if (path == null || path.isEmpty()) path = "/";
                if (uri.getRawQuery() != null) path += "?" + uri.getRawQuery();
                upstream = openSocks5(host, port, 12000);
                OutputStream uout = upstream.getOutputStream();
                StringBuilder req = new StringBuilder();
                req.append(method).append(' ').append(path).append(' ').append(version).append("\r\n");
                req.append(headers);
                req.append("Connection: close\r\n\r\n");
                uout.write(req.toString().getBytes(StandardCharsets.ISO_8859_1));
                uout.flush();
                client.setSoTimeout(0);
                upstream.setSoTimeout(0);
                pipeBidirectional(client, cin, cout, upstream);
            }
        } catch (Exception e) {
            try {
                client.getOutputStream().write("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n".getBytes(StandardCharsets.ISO_8859_1));
            } catch (Exception ignored) {}
        } finally {
            closeQuietly(upstream);
            closeQuietly(client);
        }
    }

    static Socket openSocks5(String socksHost, int socksPort, String user, String pass, String targetHost, int targetPort, int timeoutMs) throws IOException {
        Socket s = new Socket();
        try {
            s.connect(new InetSocketAddress(socksHost, socksPort), timeoutMs);
            s.setSoTimeout(timeoutMs);
            InputStream in = s.getInputStream();
            OutputStream out = s.getOutputStream();

            boolean hasAuth = user != null && !user.isEmpty();
            if (hasAuth) {
                out.write(new byte[]{0x05, 0x02, 0x00, 0x02});
            } else {
                out.write(new byte[]{0x05, 0x01, 0x00});
            }
            out.flush();

            byte[] greet = readExact(in, 2);
            if (greet[0] != 0x05) throw new IOException("SOCKS5 握手版本无效");
            int method = greet[1] & 0xFF;
            if (method == 0xFF) throw new IOException("SOCKS5 服务器拒绝当前认证方式");
            if (method == 0x02) {
                byte[] ub = (user == null ? "" : user).getBytes(StandardCharsets.UTF_8);
                byte[] pb = (pass == null ? "" : pass).getBytes(StandardCharsets.UTF_8);
                if (ub.length > 255 || pb.length > 255) throw new IOException("SOCKS5 认证信息过长");
                ByteArrayOutputStream auth = new ByteArrayOutputStream();
                auth.write(0x01);
                auth.write(ub.length);
                auth.write(ub);
                auth.write(pb.length);
                auth.write(pb);
                out.write(auth.toByteArray());
                out.flush();
                byte[] authResp = readExact(in, 2);
                if (authResp[1] != 0x00) throw new IOException("SOCKS5 用户名或密码认证失败");
            } else if (method != 0x00) {
                throw new IOException("不支持的 SOCKS5 认证方式: " + method);
            }

            // CONNECT with ATYP=0x03 (domain name — remote DNS resolution)
            byte[] hb = targetHost.getBytes(StandardCharsets.UTF_8);
            if (hb.length > 255) throw new IOException("目标域名过长");
            ByteArrayOutputStream req = new ByteArrayOutputStream();
            req.write(0x05);
            req.write(0x01); // CONNECT
            req.write(0x00); // RSV
            req.write(0x03); // DOMAINNAME
            req.write(hb.length);
            req.write(hb);
            req.write((targetPort >> 8) & 0xFF);
            req.write(targetPort & 0xFF);
            out.write(req.toByteArray());
            out.flush();

            byte[] head = readExact(in, 4);
            if (head[0] != 0x05) throw new IOException("SOCKS5 响应格式无效");
            if (head[1] != 0x00) throw new IOException("SOCKS5 连接目标失败 (code=" + (head[1] & 0xFF) + ")");
            int atyp = head[3] & 0xFF;
            if (atyp == 0x01) {
                readExact(in, 6);
            } else if (atyp == 0x03) {
                int len = in.read();
                if (len < 0) throw new EOFException();
                readExact(in, len + 2);
            } else if (atyp == 0x04) {
                readExact(in, 18);
            }
            return s;
        } catch (IOException e) {
            closeQuietly(s);
            throw e;
        }
    }

    private Socket openSocks5(String targetHost, int targetPort, int timeoutMs) throws IOException {
        return openSocks5(socksHost, socksPort, username, password, targetHost, targetPort, timeoutMs);
    }

    private static void pipeBidirectional(Socket client, InputStream cin, OutputStream cout, Socket upstream) {
        Future<?> f = WORKERS.submit(() -> {
            try {
                copyStream(cin, upstream.getOutputStream());
            } catch (IOException ignored) {
            } finally {
                try { upstream.shutdownOutput(); } catch (Exception ignored) {}
            }
        });
        try {
            copyStream(upstream.getInputStream(), cout);
        } catch (IOException ignored) {
        } finally {
            try { client.shutdownOutput(); } catch (Exception ignored) {}
            try { f.get(2, TimeUnit.SECONDS); } catch (Exception ignored) {}
        }
    }

    private static void copyStream(InputStream in, OutputStream out) throws IOException {
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) != -1) {
            out.write(buf, 0, n);
            out.flush();
        }
    }

    private static String readLine(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        int prev = -1, cur;
        while ((cur = in.read()) != -1) {
            if (cur == '\n') {
                byte[] b = out.toByteArray();
                int len = (prev == '\r' && b.length > 0) ? b.length - 1 : b.length;
                return new String(b, 0, len, StandardCharsets.ISO_8859_1);
            }
            out.write(cur);
            if (out.size() > 16384) throw new IOException("Header line too long");
            prev = cur;
        }
        return out.size() == 0 ? null : new String(out.toByteArray(), StandardCharsets.ISO_8859_1);
    }

    private static byte[] readExact(InputStream in, int len) throws IOException {
        byte[] buf = new byte[len];
        int off = 0;
        while (off < len) {
            int n = in.read(buf, off, len - off);
            if (n < 0) throw new EOFException("SOCKS5 连接意外中断");
            off += n;
        }
        return buf;
    }

    private static void closeQuietly(Closeable c) {
        if (c != null) try { c.close(); } catch (Exception ignored) {}
    }
}
