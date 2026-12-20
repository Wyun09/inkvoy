package io.github.deepseekbridge;

import android.content.Context;
import android.system.Os;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

/**
 * Manages the host-direct toolchain environment on unrooted Android 10+ devices.
 *
 * Solves SELinux app_data_file execve denials by invoking ELF binaries via
 * /system/bin/linker64 with LD_LIBRARY_PATH, injecting TLS CA certificates,
 * fixing hardcoded /data/data/com.termux/files/usr paths, and generating a
 * pure POSIX (/system/bin/sh / mksh) environment bootstrap script.
 */
final class HostToolchain {
    private static final Set<String> RESERVED_NAMES = new HashSet<>(Arrays.asList(
            "sh", "test", "[", "echo", "printf", "true", "false", "pwd", "cd",
            "kill", "read", "exit", "exec", "eval", "export", "unset", "shift",
            "trap", "umask", "wait", "alias", "unalias", "type", "command", "set",
            "fc", "bg", "fg", "jobs", "times", "ulimit", "getopts", "let", "print",
            "whence", "typeset", "local", "return", "break", "continue", "readonly",
            "env", "which", "id", "ls", "cat", "cp", "mv", "rm", "mkdir", "rmdir",
            "chmod", "chown", "ln", "touch", "head", "tail", "cut", "sort", "uniq",
            "wc", "tr", "sed", "grep", "find", "xargs", "mktemp", "dirname",
            "basename", "realpath", "readlink", "stat", "df", "du", "ps", "sleep",
            "date", "uname", "whoami", "expr", "seq", "tee", "yes", "dd", "sync",
            "mount", "umount", "su", "toybox", "awk", "screencap", "input", "am", "pm"
    ));

    private HostToolchain() {}

    static String quoteShell(String text) {
        return "'" + text.replace("'", "'\\''") + "'";
    }

    /**
     * Locates the unpacked Termux-style toolchain directory.
     * Priority:
     * 1. <filesDir>/toolchain (relocated outside project dir)
     * 2. <projectDir>/.termux (current workspace toolchain)
     * 3. <filesDir>/.termux
     * 4. Any <filesDir>/projects/<id>/.termux (shared reuse across projects)
     */
    static File resolveToolchainDir(Context context, File projectDir) {
        File filesDir = context.getFilesDir();
        List<File> candidates = new ArrayList<>();
        candidates.add(new File(filesDir, "toolchain"));
        if (projectDir != null) {
            candidates.add(new File(projectDir, ".termux"));
        }
        candidates.add(new File(filesDir, ".termux"));
        for (File c : candidates) {
            if (isValidToolchain(c)) return c;
        }
        File projectsRoot = new File(filesDir, "projects");
        File[] projects = projectsRoot.listFiles();
        if (projects != null) {
            Arrays.sort(projects, (a, b) -> Long.compare(b.lastModified(), a.lastModified()));
            for (File p : projects) {
                if (!p.isDirectory()) continue;
                File candidate = new File(p, ".termux");
                if (isValidToolchain(candidate)) return candidate;
            }
        }
        return null;
    }

    private static boolean isValidToolchain(File dir) {
        return dir != null && dir.isDirectory() && new File(dir, "bin").isDirectory();
    }

    static File detectCertFile(File toolchainDir) {
        if (toolchainDir == null) return null;
        String[] rels = {
                "etc/tls/cert.pem",
                "etc/ssl/cert.pem",
                "etc/ssl/certs/ca-certificates.crt"
        };
        for (String rel : rels) {
            File f = new File(toolchainDir, rel);
            if (f.isFile() && f.length() > 0) return f;
        }
        return null;
    }

    static String detectPythonPath(File toolchainDir) {
        if (toolchainDir == null) return null;
        File libDir = new File(toolchainDir, "lib");
        File[] children = libDir.listFiles();
        if (children == null) return null;
        String best = null;
        for (File f : children) {
            if (f.isDirectory() && f.getName().startsWith("python3.")) {
                if (best == null || f.getName().compareTo(best) > 0) {
                    best = f.getName();
                }
            }
        }
        if (best == null) return null;
        File pyLib = new File(libDir, best);
        return pyLib.getAbsolutePath()
                + ":" + new File(pyLib, "lib-dynload").getAbsolutePath()
                + ":" + new File(pyLib, "site-packages").getAbsolutePath();
    }

    static void ensureLibrarySymlinks(File toolchainDir) {
        if (toolchainDir == null) return;
        File libDir = new File(toolchainDir, "lib");
        if (!libDir.isDirectory()) return;
        File bz2Target = new File(libDir, "libbz2.so.1.0.8");
        File bz2Link = new File(libDir, "libbz2.so.1.0");
        if (bz2Target.isFile() && !bz2Link.exists()) {
            try {
                Os.symlink("libbz2.so.1.0.8", bz2Link.getAbsolutePath());
            } catch (Throwable ignored) {}
        }
    }

    static boolean isElfFile(File file) {
        if (file == null || !file.isFile() || file.length() < 4) return false;
        try (FileInputStream in = new FileInputStream(file)) {
            byte[] header = new byte[4];
            if (in.read(header) != 4) return false;
            return header[0] == 0x7f && header[1] == 'E' && header[2] == 'L' && header[3] == 'F';
        } catch (IOException ignored) {
            return false;
        }
    }

    static String readShebang(File file) {
        if (file == null || !file.isFile() || file.length() < 3) return null;
        try (BufferedReader br = new BufferedReader(new InputStreamReader(new FileInputStream(file), StandardCharsets.UTF_8))) {
            String first = br.readLine();
            if (first != null && first.startsWith("#!")) {
                return first.substring(2).trim();
            }
        } catch (IOException ignored) {}
        return null;
    }

    /**
     * Generates or updates the POSIX /system/bin/sh environment bootstrap file.
     * Sourced via ENV (interactive mksh) or `. env.sh` (non-interactive commands)
     * so ELF binaries execute via /system/bin/linker64 without hitting SELinux app_data_file execve denials.
     */
    static synchronized File ensureEnvScript(Context context, File projectDir, File toolchainDir) {
        File envDir = new File(context.getFilesDir(), "host-env");
        if (!envDir.isDirectory()) envDir.mkdirs();
        File envFile = new File(envDir, "env.sh");
        File tmpDir = projectDir != null ? new File(projectDir, ".tmp") : new File(context.getCacheDir(), "inkvoy-tmp");
        if (!tmpDir.isDirectory()) tmpDir.mkdirs();

        StringBuilder sb = new StringBuilder(8192);
        sb.append("# Auto-generated Inkvoy host-direct POSIX environment (mksh compatible)\n");
        if (projectDir != null) {
            sb.append("WORKSPACE=").append(quoteShell(projectDir.getAbsolutePath())).append("; export WORKSPACE\n");
            sb.append("HOME=").append(quoteShell(projectDir.getAbsolutePath())).append("; export HOME\n");
        }
        sb.append("TMPDIR=").append(quoteShell(tmpDir.getAbsolutePath())).append("; export TMPDIR\n");
        sb.append("SHELL='/system/bin/sh'; export SHELL\n");
        sb.append("CONFIG_SHELL='/system/bin/sh'; export CONFIG_SHELL\n");
        sb.append("npm_config_script_shell='/system/bin/sh'; export npm_config_script_shell\n");
        sb.append("npm_config_cache=").append(quoteShell(new File(tmpDir, "npm-cache").getAbsolutePath())).append("; export npm_config_cache\n");

        String nativeLib = context.getApplicationInfo().nativeLibraryDir;
        sb.append("INKVOY_NATIVE_LIB=").append(quoteShell(nativeLib)).append("; export INKVOY_NATIVE_LIB\n");
        sb.append("INKVOY_FILES_DIR=").append(quoteShell(context.getFilesDir().getAbsolutePath())).append("; export INKVOY_FILES_DIR\n");
        java.util.Map<String, String> proxyEnv = NetworkSettings.getTerminalProxyEnv(context);
        if (!proxyEnv.isEmpty()) {
            for (java.util.Map.Entry<String, String> pe : proxyEnv.entrySet()) {
                sb.append(pe.getKey()).append("=").append(quoteShell(pe.getValue())).append("; export ").append(pe.getKey()).append("\n");
            }
        } else {
            sb.append("unset HTTP_PROXY HTTPS_PROXY http_proxy https_proxy ALL_PROXY all_proxy\n");
        }

        if (toolchainDir != null) {
            String prefix = toolchainDir.getAbsolutePath();
            sb.append("PREFIX=").append(quoteShell(prefix)).append("; export PREFIX\n");
            sb.append("INKVOY_TOOLCHAIN=").append(quoteShell(prefix)).append("; export INKVOY_TOOLCHAIN\n");
            sb.append("PATH=").append(quoteShell(prefix + "/bin:/system/bin:/system/xbin:/vendor/bin:" + nativeLib)).append("; export PATH\n");
            sb.append("LD_LIBRARY_PATH=").append(quoteShell(prefix + "/lib:" + prefix + "/libexec/termux:" + nativeLib)).append("; export LD_LIBRARY_PATH\n");

            File cert = detectCertFile(toolchainDir);
            if (cert != null) {
                String certPath = cert.getAbsolutePath();
                sb.append("SSL_CERT_FILE=").append(quoteShell(certPath)).append("; export SSL_CERT_FILE\n");
                sb.append("NODE_EXTRA_CA_CERTS=").append(quoteShell(certPath)).append("; export NODE_EXTRA_CA_CERTS\n");
                sb.append("CURL_CA_BUNDLE=").append(quoteShell(certPath)).append("; export CURL_CA_BUNDLE\n");
                sb.append("REQUESTS_CA_BUNDLE=").append(quoteShell(certPath)).append("; export REQUESTS_CA_BUNDLE\n");
                sb.append("GIT_SSL_CAINFO=").append(quoteShell(certPath)).append("; export GIT_SSL_CAINFO\n");
            }

            String pyPath = detectPythonPath(toolchainDir);
            if (pyPath != null) {
                sb.append("PYTHONHOME=").append(quoteShell(prefix)).append("; export PYTHONHOME\n");
                sb.append("PYTHONPATH=").append(quoteShell(pyPath)).append("; export PYTHONPATH\n");
            }

            sb.append("inkvoy_exec() {\n");
            sb.append("  _ib=\"$1\"; shift\n");
            sb.append("  LD_LIBRARY_PATH=\"${PREFIX}/lib:${PREFIX}/libexec/termux:${INKVOY_NATIVE_LIB}\" /system/bin/linker64 \"$_ib\" \"$@\"\n");
            sb.append("}\n");

            Set<String> defined = new HashSet<>();
            File binDir = new File(toolchainDir, "bin");
            File nodeBin = new File(binDir, "node");
            File npmCli = new File(toolchainDir, "lib/node_modules/npm/bin/npm-cli.js");
            File npxCli = new File(toolchainDir, "lib/node_modules/npm/bin/npx-cli.js");
            File py3Bin = new File(binDir, "python3");
            if (!py3Bin.isFile()) py3Bin = new File(binDir, "python");

            if (nodeBin.isFile()) {
                sb.append("node() { inkvoy_exec \"$PREFIX/bin/node\" \"$@\"; }\n");
                defined.add("node");
                if (npmCli.isFile()) {
                    sb.append("npm() { inkvoy_exec \"$PREFIX/bin/node\" \"$PREFIX/lib/node_modules/npm/bin/npm-cli.js\" \"$@\"; }\n");
                    defined.add("npm");
                }
                if (npxCli.isFile()) {
                    sb.append("npx() { inkvoy_exec \"$PREFIX/bin/node\" \"$PREFIX/lib/node_modules/npm/bin/npx-cli.js\" \"$@\"; }\n");
                    defined.add("npx");
                }
            }

            if (py3Bin.isFile()) {
                String pyName = py3Bin.getName();
                sb.append("python3() { inkvoy_exec \"$PREFIX/bin/").append(pyName).append("\" \"$@\"; }\n");
                sb.append("python() { inkvoy_exec \"$PREFIX/bin/").append(pyName).append("\" \"$@\"; }\n");
                sb.append("pip3() { inkvoy_exec \"$PREFIX/bin/").append(pyName).append("\" -m pip \"$@\"; }\n");
                sb.append("pip() { inkvoy_exec \"$PREFIX/bin/").append(pyName).append("\" -m pip \"$@\"; }\n");
                defined.add("python3");
                defined.add("python");
                defined.add("pip3");
                defined.add("pip");
            }

            File aptGetBin = new File(binDir, "apt-get");
            if (aptGetBin.isFile()) {
                sb.append("eval 'apt-get() { inkvoy_exec \"$PREFIX/bin/apt-get\" -o Dir::Etc=\"$PREFIX/etc/apt\" -o Dir::State=\"$PREFIX/var/lib/apt\" -o Dir::Cache=\"$PREFIX/var/cache/apt\" -o Dir::State::status=\"$PREFIX/var/lib/dpkg/status\" \"$@\"; }' 2>/dev/null || true\n");
                defined.add("apt-get");
            }

            File[] bins = binDir.listFiles();
            if (bins != null) {
                Arrays.sort(bins, (a, b) -> a.getName().compareTo(b.getName()));
                for (File f : bins) {
                    String name = f.getName();
                    if (defined.contains(name) || RESERVED_NAMES.contains(name)) continue;
                    if (!name.matches("[A-Za-z_][A-Za-z0-9_-]*")) continue;
                    String body = null;
                    if (isElfFile(f)) {
                        body = "inkvoy_exec \"$PREFIX/bin/" + name + "\" \"$@\"";
                    } else {
                        String shebang = readShebang(f);
                        if (shebang != null) {
                            if (shebang.contains("node") && nodeBin.isFile()) {
                                body = "inkvoy_exec \"$PREFIX/bin/node\" \"$PREFIX/bin/" + name + "\" \"$@\"";
                            } else if (shebang.contains("python") && py3Bin.isFile()) {
                                body = "inkvoy_exec \"$PREFIX/bin/" + py3Bin.getName() + "\" \"$PREFIX/bin/" + name + "\" \"$@\"";
                            } else if (shebang.contains("bash") && new File(binDir, "bash").isFile()) {
                                body = "inkvoy_exec \"$PREFIX/bin/bash\" \"$PREFIX/bin/" + name + "\" \"$@\"";
                            } else if (shebang.contains("sh")) {
                                body = "/system/bin/sh \"$PREFIX/bin/" + name + "\" \"$@\"";
                            }
                        }
                    }
                    if (body != null) {
                        if (name.indexOf('-') >= 0) {
                            sb.append("eval '").append(name).append("() { ").append(body).append("; }' 2>/dev/null || true\n");
                        } else {
                            sb.append(name).append("() { ").append(body).append("; }\n");
                        }
                        defined.add(name);
                    }
                }
            }
        } else {
            sb.append("PATH=").append(quoteShell("/system/bin:/system/xbin:/vendor/bin:" + nativeLib)).append("; export PATH\n");
            sb.append("LD_LIBRARY_PATH=").append(quoteShell(nativeLib)).append("; export LD_LIBRARY_PATH\n");
        }

        // Built-in POSIX utility functions for diagnostics, cleanup, migration, and package installation
        sb.append("inkvoy_env() {\n");
        sb.append("  echo \"WORKSPACE=${WORKSPACE:-}\"\n");
        sb.append("  echo \"PREFIX=${PREFIX:-<not found>}\"\n");
        sb.append("  echo \"TMPDIR=${TMPDIR:-}\"\n");
        sb.append("  echo \"SSL_CERT_FILE=${SSL_CERT_FILE:-<none>}\"\n");
        sb.append("  echo \"SHELL=${SHELL:-/system/bin/sh}\"\n");
        sb.append("  for _t in node npm bash curl gawk python3 pip3 git dpkg; do\n");
        sb.append("    if [ -n \"${PREFIX:-}\" ] && [ -f \"$PREFIX/bin/$_t\" ]; then\n");
        sb.append("      echo \"  [OK] $_t ($PREFIX/bin/$_t)\"\n");
        sb.append("    else\n");
        sb.append("      echo \"  [--] $_t (missing)\"\n");
        sb.append("    fi\n");
        sb.append("  done\n");
        sb.append("}\n");

        sb.append("inkvoy_clean() {\n");
        sb.append("  _t=\"${TMPDIR:-$WORKSPACE/.tmp}\"\n");
        sb.append("  rm -rf \"$_t/debs\" \"$_t/npm-cache\" \"$_t\"/*.deb \"$_t/Packages\" 2>/dev/null || true\n");
        sb.append("  mkdir -p \"$_t\"\n");
        sb.append("  echo \"Cleaned temporary caches in $_t\"\n");
        sb.append("}\n");

        sb.append("inkvoy_migrate_toolchain() {\n");
        sb.append("  _src=\"$WORKSPACE/.termux\"\n");
        sb.append("  _dst=\"$INKVOY_FILES_DIR/toolchain\"\n");
        sb.append("  if [ ! -d \"$_src/bin\" ]; then echo \"No $WORKSPACE/.termux found.\"; return 1; fi\n");
        sb.append("  if [ -d \"$_dst/bin\" ]; then echo \"Target $_dst already exists.\"; return 1; fi\n");
        sb.append("  mv \"$_src\" \"$_dst\" && echo \"Migrated toolchain to $_dst. New commands will use it automatically.\"\n");
        sb.append("}\n");

        sb.append("inkvoy_install_pkg() {\n");
        sb.append("  if [ -z \"${PREFIX:-}\" ] || [ ! -d \"$PREFIX/bin\" ]; then echo \"Toolchain PREFIX not found.\"; return 1; fi\n");
        sb.append("  if [ $# -lt 1 ]; then echo \"Usage: inkvoy_install_pkg <pkg1> [pkg2 ...]\"; return 1; fi\n");
        sb.append("  _repo='https://packages-cf.termux.dev/apt/termux-main'\n");
        sb.append("  _idx=\"$TMPDIR/termux-Packages\"\n");
        sb.append("  mkdir -p \"$TMPDIR/debs\" \"$TMPDIR/extract\"\n");
        sb.append("  if [ ! -s \"$_idx\" ]; then\n");
        sb.append("    echo \"Fetching Termux aarch64 package index...\"\n");
        sb.append("    curl -fsSL \"$_repo/dists/stable/main/binary-aarch64/Packages\" -o \"$_idx\" || return 1\n");
        sb.append("  fi\n");
        sb.append("  for _pkg in \"$@\"; do\n");
        sb.append("    _fn=$(/system/bin/awk -v p=\"$_pkg\" '$0==\"Package: \"p{f=1;next} f&&/^Filename: /{print $2;exit} f&&/^$/{f=0}' \"$_idx\")\n");
        sb.append("    if [ -z \"$_fn\" ]; then echo \"Package not found: $_pkg\"; continue; fi\n");
        sb.append("    _deb=\"$TMPDIR/debs/${_pkg}.deb\"\n");
        sb.append("    echo \"Downloading $_pkg ($_fn)...\"\n");
        sb.append("    curl -fsSL \"$_repo/$_fn\" -o \"$_deb\" || return 1\n");
        sb.append("    rm -rf \"$TMPDIR/extract\" && mkdir -p \"$TMPDIR/extract\"\n");
        sb.append("    if [ -f \"$PREFIX/bin/dpkg-deb\" ]; then\n");
        sb.append("      inkvoy_exec \"$PREFIX/bin/dpkg-deb\" -x \"$_deb\" \"$TMPDIR/extract\" || return 1\n");
        sb.append("    else\n");
        sb.append("      echo \"dpkg-deb not found in $PREFIX/bin\"; return 1\n");
        sb.append("    fi\n");
        sb.append("    if [ -d \"$TMPDIR/extract/data/data/com.termux/files/usr\" ]; then\n");
        sb.append("      cp -af \"$TMPDIR/extract/data/data/com.termux/files/usr/.\" \"$PREFIX/\" || return 1\n");
        sb.append("    fi\n");
        sb.append("    rm -f \"$_deb\"\n");
        sb.append("    echo \"Installed $_pkg\"\n");
        sb.append("  done\n");
        sb.append("  rm -rf \"$TMPDIR/extract\"\n");
        sb.append("  echo \"Done. Open a new terminal or run the next command to activate new binaries.\"\n");
        sb.append("}\n");

        sb.append("inkvoy_install_python() {\n");
        sb.append("  inkvoy_install_pkg libandroid-support libandroid-posix-semaphore libffi libexpat libsqlite gdbm readline ncurses zlib openssl libbz2 liblzma libcrypt mpdecimal python python-pip\n");
        sb.append("}\n");

        sb.append("eval 'inkvoy-env() { inkvoy_env \"$@\"; }' 2>/dev/null || true\n");
        sb.append("eval 'inkvoy-clean() { inkvoy_clean \"$@\"; }' 2>/dev/null || true\n");
        sb.append("eval 'inkvoy-migrate-toolchain() { inkvoy_migrate_toolchain \"$@\"; }' 2>/dev/null || true\n");
        sb.append("eval 'inkvoy-install-pkg() { inkvoy_install_pkg \"$@\"; }' 2>/dev/null || true\n");
        sb.append("eval 'inkvoy-install-python() { inkvoy_install_python \"$@\"; }' 2>/dev/null || true\n");
        sb.append(":\n");

        try {
            File temp = new File(envDir, "env.sh.tmp");
            try (FileOutputStream out = new FileOutputStream(temp)) {
                out.write(sb.toString().getBytes(StandardCharsets.UTF_8));
            }
            if (!temp.renameTo(envFile)) {
                try (FileOutputStream out = new FileOutputStream(envFile)) {
                    out.write(sb.toString().getBytes(StandardCharsets.UTF_8));
                }
                temp.delete();
            }
        } catch (IOException ignored) {}
        return envFile;
    }

    static Map<String, String> buildEnvironment(Context context, File projectDir) {
        String lib = context.getApplicationInfo().nativeLibraryDir;
        File prootTmp = new File(context.getCacheDir(), "inkvoy-tmp");
        if (!prootTmp.isDirectory()) prootTmp.mkdirs();

        File workTmp = projectDir != null ? new File(projectDir, ".tmp") : prootTmp;
        if (!workTmp.isDirectory()) workTmp.mkdirs();

        File toolchain = resolveToolchainDir(context, projectDir);
        if (toolchain != null) {
            ensureLibrarySymlinks(toolchain);
        }
        File envFile = ensureEnvScript(context, projectDir, toolchain);

        Map<String, String> env = new HashMap<>();
        String home = projectDir != null ? projectDir.getAbsolutePath() : context.getFilesDir().getAbsolutePath();
        env.put("HOME", home);
        env.put("WORKSPACE", home);
        env.put("TMPDIR", workTmp.getAbsolutePath());
        env.put("SHELL", "/system/bin/sh");
        env.put("CONFIG_SHELL", "/system/bin/sh");
        env.put("ENV", envFile.getAbsolutePath());
        env.put("TERM", "xterm-256color");
        env.put("LANG", "C.UTF-8");
        env.put("COLORTERM", "truecolor");
        env.put("ANDROID_ROOT", "/system");
        env.put("ANDROID_DATA", "/data");
        env.put("INKVOY_NATIVE_LIB", lib);
        env.put("INKVOY_FILES_DIR", context.getFilesDir().getAbsolutePath());
        env.put("npm_config_script_shell", "/system/bin/sh");
        env.put("npm_config_cache", new File(workTmp, "npm-cache").getAbsolutePath());
        env.put("PROOT_LOADER", lib + "/libproot_loader.so");
        env.put("PROOT_TMP_DIR", prootTmp.getPath());
        env.put("PROOT_NO_SECCOMP", "1");

        if (toolchain != null) {
            String prefix = toolchain.getAbsolutePath();
            env.put("PREFIX", prefix);
            env.put("INKVOY_TOOLCHAIN", prefix);
            env.put("PATH", prefix + "/bin:/system/bin:/system/xbin:/vendor/bin:" + lib);
            env.put("LD_LIBRARY_PATH", prefix + "/lib:" + prefix + "/libexec/termux:" + lib);

            File cert = detectCertFile(toolchain);
            if (cert != null) {
                String certPath = cert.getAbsolutePath();
                env.put("SSL_CERT_FILE", certPath);
                env.put("NODE_EXTRA_CA_CERTS", certPath);
                env.put("CURL_CA_BUNDLE", certPath);
                env.put("REQUESTS_CA_BUNDLE", certPath);
                env.put("GIT_SSL_CAINFO", certPath);
            }

            String pyPath = detectPythonPath(toolchain);
            if (pyPath != null) {
                env.put("PYTHONHOME", prefix);
                env.put("PYTHONPATH", pyPath);
            }
        } else {
            env.put("PATH", "/system/bin:/system/xbin:/vendor/bin:" + lib);
            env.put("LD_LIBRARY_PATH", lib);
        }
        return env;
    }

    static String rewriteVirtualPath(Context context, File projectDir, String value) {
        if (value == null) return "";
        String out = value;
        if (projectDir != null) {
            String ws = projectDir.getAbsolutePath();
            if (out.equals("/workspace")) {
                out = ws;
            } else if (out.startsWith("/workspace/")) {
                out = ws + out.substring("/workspace".length());
            }
        }
        String pluginsDir = new File(context.getFilesDir(), "studio-plugins").getAbsolutePath();
        if (out.equals("/studio-plugins")) {
            out = pluginsDir;
        } else if (out.startsWith("/studio-plugins/")) {
            out = pluginsDir + out.substring("/studio-plugins".length());
        }
        return out;
    }

    /**
     * Builds a host-direct `exec ...` command line for STDIO MCP servers.
     * Routes ELF binaries and Node/Python/Bash scripts through /system/bin/linker64
     * so `exec` never fails with SELinux app_data_file Permission denied.
     */
    static String buildMcpExecCommand(Context context, File projectDir, JSONObject config) throws Exception {
        File toolchain = resolveToolchainDir(context, projectDir);
        StringBuilder cmd = new StringBuilder();
        JSONObject variables = config.optJSONObject("env");
        if (variables != null) {
            for (Iterator<String> keys = variables.keys(); keys.hasNext(); ) {
                String key = keys.next();
                if (key.matches("[A-Za-z_][A-Za-z0-9_]*")) {
                    String val = rewriteVirtualPath(context, projectDir, variables.getString(key));
                    cmd.append(key).append('=').append(quoteShell(val)).append(' ');
                }
            }
        }
        cmd.append("exec");

        String rawBin = rewriteVirtualPath(context, projectDir, config.getString("command"));
        List<String> argList = new ArrayList<>();
        JSONArray arguments = config.optJSONArray("args");
        if (arguments != null) {
            for (int i = 0; i < arguments.length(); i++) {
                argList.add(rewriteVirtualPath(context, projectDir, arguments.getString(i)));
            }
        }

        List<String> resolved = resolveDirectInvocation(toolchain, projectDir, rawBin);
        for (String token : resolved) {
            cmd.append(' ').append(quoteShell(token));
        }
        for (String a : argList) {
            cmd.append(' ').append(quoteShell(a));
        }
        return cmd.toString();
    }

    private static List<String> resolveDirectInvocation(File toolchain, File projectDir, String rawBin) {
        if (toolchain == null) {
            return Collections.singletonList(rawBin);
        }
        File binDir = new File(toolchain, "bin");
        File nodeBin = new File(binDir, "node");
        File npmCli = new File(toolchain, "lib/node_modules/npm/bin/npm-cli.js");
        File npxCli = new File(toolchain, "lib/node_modules/npm/bin/npx-cli.js");
        File py3Bin = new File(binDir, "python3");
        if (!py3Bin.isFile()) py3Bin = new File(binDir, "python");

        if ("npm".equals(rawBin) && nodeBin.isFile() && npmCli.isFile()) {
            return Arrays.asList("/system/bin/linker64", nodeBin.getAbsolutePath(), npmCli.getAbsolutePath());
        }
        if ("npx".equals(rawBin) && nodeBin.isFile() && npxCli.isFile()) {
            return Arrays.asList("/system/bin/linker64", nodeBin.getAbsolutePath(), npxCli.getAbsolutePath());
        }
        if (("pip".equals(rawBin) || "pip3".equals(rawBin)) && py3Bin.isFile()) {
            return Arrays.asList("/system/bin/linker64", py3Bin.getAbsolutePath(), "-m", "pip");
        }
        if (("python".equals(rawBin) || "python3".equals(rawBin)) && py3Bin.isFile()) {
            return Arrays.asList("/system/bin/linker64", py3Bin.getAbsolutePath());
        }

        File candidate = null;
        if (rawBin.indexOf('/') < 0) {
            File inToolchain = new File(binDir, rawBin);
            if (inToolchain.isFile()) candidate = inToolchain;
        } else {
            File direct = rawBin.startsWith("/") ? new File(rawBin) : new File(projectDir, rawBin);
            if (direct.isFile()) candidate = direct;
        }

        if (candidate != null) {
            String abs = candidate.getAbsolutePath();
            if (!abs.startsWith("/system/") && !abs.startsWith("/vendor/") && !abs.startsWith("/apex/")) {
                if (isElfFile(candidate)) {
                    return Arrays.asList("/system/bin/linker64", abs);
                }
                String shebang = readShebang(candidate);
                if (shebang != null) {
                    if (shebang.contains("node") && nodeBin.isFile()) {
                        return Arrays.asList("/system/bin/linker64", nodeBin.getAbsolutePath(), abs);
                    }
                    if (shebang.contains("python") && py3Bin.isFile()) {
                        return Arrays.asList("/system/bin/linker64", py3Bin.getAbsolutePath(), abs);
                    }
                    if (shebang.contains("bash") && new File(binDir, "bash").isFile()) {
                        return Arrays.asList("/system/bin/linker64", new File(binDir, "bash").getAbsolutePath(), abs);
                    }
                    if (shebang.contains("sh")) {
                        return Arrays.asList("/system/bin/sh", abs);
                    }
                }
            }
        }
        return Collections.singletonList(rawBin);
    }

    static JSONArray detectAvailableTools(File toolchainDir) {
        JSONArray list = new JSONArray();
        try {
            list.put(new JSONObject().put("name", "sh (mksh)").put("kind", "SYS").put("version", "/system/bin/sh"));
            list.put(new JSONObject().put("name", "toybox").put("kind", "SYS").put("version", "/system/bin/toybox"));
            if (toolchainDir != null) {
                File binDir = new File(toolchainDir, "bin");
                String[][] checks = {
                        {"node", "RUNTIME"},
                        {"npm", "PKG"},
                        {"bash", "SHELL"},
                        {"curl", "NET"},
                        {"gawk", "CLI"},
                        {"python3", "RUNTIME"},
                        {"git", "VCS"},
                        {"dpkg", "PKG"},
                        {"tar", "CLI"},
                        {"unzip", "CLI"}
                };
                for (String[] c : checks) {
                    boolean present = new File(binDir, c[0]).isFile()
                            || ("npm".equals(c[0]) && new File(toolchainDir, "lib/node_modules/npm/bin/npm-cli.js").isFile());
                    if (present) {
                        list.put(new JSONObject()
                                .put("name", c[0])
                                .put("kind", c[1])
                                .put("version", "linker64 自动代理"));
                    }
                }
            }
        } catch (Exception ignored) {}
        return list;
    }
}
