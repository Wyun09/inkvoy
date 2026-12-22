package io.github.deepseekbridge;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.graphics.Color;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.view.inputmethod.InputMethodManager;
import android.webkit.WebView;
import android.widget.*;
import org.json.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;

/** Packaged UI and protocol engine share the trusted local WebView. The remote
 * browser is a separate native layer in the measured browser slot. */
public final class MainActivity extends Activity {
    private BridgeService service;
    private boolean bound;
    private FrameLayout root;
    private Boolean appliedDark;
    private int safeTopCss = 0, safeBottomCss = 0;
    private String importProject, exportProject, exportPath, exportSessionId;
    private volatile boolean runtimeDownloading = false;
    private final ServiceConnection connection = new ServiceConnection() {
        @Override public void onServiceConnected(ComponentName name, IBinder binder) {
            service = ((BridgeService.LocalBinder) binder).service();
            if(service.runtime==null){showStartupFailure(service.startupFailure);service.stopBridge();return;}
            service.runtime.attachContext(MainActivity.this);
            service.runtime.resumeWebviews();
            service.runtime.uiHost = (action, argument) -> handleAction(action, argument);
            service.runtime.onChange = () -> refresh();
            service.runtime.onLayout = () -> applyBrowserLayout();
            refresh();
        }
        @Override public void onServiceDisconnected(ComponentName name) { service = null; Toast.makeText(MainActivity.this, "服务已断开，请重新打开应用", Toast.LENGTH_LONG).show(); }
    };
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        DisplayMode.apply(this);
        if(state!=null){importProject=state.getString("importProject");exportProject=state.getString("exportProject");exportPath=state.getString("exportPath");exportSessionId=state.getString("exportSessionId");}
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        root = new FrameLayout(this); root.setBackgroundColor(Color.rgb(242, 247, 250));
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            float density = Math.max(1f, getResources().getDisplayMetrics().density);
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars());
                android.graphics.Insets keyboard = insets.getInsets(WindowInsets.Type.ime());
                android.graphics.Insets cutout = insets.getInsets(WindowInsets.Type.displayCutout());
                boolean full = DisplayMode.fullscreen(this);
                int topPx = Math.max(full ? 0 : bars.top, cutout.top);
                int navBottomPx = Math.max(cutout.bottom, full ? 0 : bars.bottom);
                int imeBottomPx = keyboard.bottom;
                safeTopCss = Math.round(topPx / density);
                safeBottomCss = imeBottomPx > 0 ? 0 : Math.round(navBottomPx / density);
                view.setPadding(Math.max(bars.left, cutout.left), 0, Math.max(bars.right, cutout.right), imeBottomPx);
            } else {
                boolean full = DisplayMode.fullscreen(this);
                int topPx = full ? 0 : insets.getSystemWindowInsetTop();
                int rawBottom = insets.getSystemWindowInsetBottom();
                int imeBottomPx = rawBottom > density * 100 ? rawBottom : 0;
                safeTopCss = Math.round(topPx / density);
                safeBottomCss = imeBottomPx > 0 ? 0 : Math.round((full ? 0 : rawBottom) / density);
                view.setPadding(insets.getSystemWindowInsetLeft(), 0, insets.getSystemWindowInsetRight(), imeBottomPx);
            }
            pushSafeInsets();
            return insets;
        });
        setContentView(root);
        String previousFailure=CrashDiagnostics.read(this);
        if(!previousFailure.isEmpty()){showStartupFailure(previousFailure);return;}
        launchBridge();
    }
    private void pushSafeInsets() {
        if (!available() || service.runtime.engine == null) return;
        String js = "document.documentElement.style.setProperty('--safe-top','" + safeTopCss + "px');"
            + "document.documentElement.style.setProperty('--safe-bottom','" + safeBottomCss + "px');";
        service.runtime.engine.post(() -> {
            if (available() && service.runtime.engine != null) service.runtime.engine.evaluateJavascript(js, null);
        });
    }
    private boolean available(){return service!=null&&service.runtime!=null;}
    @Override public void onWindowFocusChanged(boolean focused){super.onWindowFocusChanged(focused);if(focused)DisplayMode.applyFullscreen(this);}
    @Override public void onConfigurationChanged(android.content.res.Configuration configuration){super.onConfigurationChanged(configuration);DisplayMode.applyFullscreen(this);if(root!=null)root.post(()->{if(available()){service.runtime.engine.evaluateJavascript("window.dispatchEvent(new Event('resize'))",null);applyBrowserLayout();service.runtime.publishUi();}});}
    private void launchBridge(){
        root.removeAllViews();
        int major = 0;
        try { major = Integer.parseInt((WebView.getCurrentWebViewPackage()!=null?WebView.getCurrentWebViewPackage().versionName:"120").split("\\.")[0]); } catch (Exception ignored) {}
        if (major < 120) {
            new AlertDialog.Builder(this).setTitle("请更新浏览器组件").setMessage("请更新 Android System WebView 或当前系统使用的 Chrome，再重新打开本应用。需要 Chromium 120 及以上。").setPositiveButton("关闭", (dialog, which) -> finish()).setCancelable(false).show(); return;
        }
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[]{ Manifest.permission.POST_NOTIFICATIONS }, 10);
        try{
            startForegroundService(new Intent(this, BridgeService.class));
            bound = bindService(new Intent(this, BridgeService.class), connection, BIND_AUTO_CREATE);
            if(!bound)showStartupFailure(CrashDiagnostics.record(this,"bind service",new IllegalStateException("无法绑定本机服务")));
        }catch(Throwable error){showStartupFailure(CrashDiagnostics.record(this,"launch service",error));}
    }
    private void showStartupFailure(String diagnostic){
        if(diagnostic==null||diagnostic.isEmpty())diagnostic="本机服务初始化失败，请复制诊断信息。";
        final String report=diagnostic;
        root.removeAllViews();
        ScrollView scroll=new ScrollView(this);scroll.setFillViewport(true);
        LinearLayout content=new LinearLayout(this);content.setOrientation(LinearLayout.VERTICAL);
        int space=(int)(24*getResources().getDisplayMetrics().density);content.setPadding(space,space,space,space);scroll.addView(content);
        TextView title=new TextView(this);title.setText("启动遇到问题");title.setTextSize(24);title.setTextColor(Color.rgb(32,69,55));content.addView(title);
        TextView help=new TextView(this);help.setText("启动错误已保存在本机。可以复制诊断或重试，原有聊天、登录和项目文件均保留。");help.setTextSize(16);help.setPadding(0,space,0,space);content.addView(help);
        Button retry=new Button(this);retry.setText("重试启动");retry.setOnClickListener(v->{
            if(available()){service.runtime.onChange=null;service.runtime.onLayout=null;service.runtime.uiHost=null;service.runtime.detachContext();}
            if(bound){unbindService(connection);bound=false;}service=null;stopService(new Intent(this,BridgeService.class));
            CrashDiagnostics.clear(this);launchBridge();
        });content.addView(retry);
        Button copy=new Button(this);copy.setText("复制诊断");copy.setOnClickListener(v->{((ClipboardManager)getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("DeepSeek 启动诊断",report));Toast.makeText(this,"诊断已复制",Toast.LENGTH_SHORT).show();});content.addView(copy);
        TextView trace=new TextView(this);trace.setText(report);trace.setTextSize(12);trace.setTextIsSelectable(true);trace.setPadding(0,space,0,space);content.addView(trace);
        root.addView(scroll,new FrameLayout.LayoutParams(-1,-1));
    }
    private void attach(View child) {
        if (child.getParent() == root) return;
        if (child.getParent() instanceof ViewGroup) ((ViewGroup) child.getParent()).removeView(child);
        root.addView(child, new FrameLayout.LayoutParams(-1, -1));
    }
    private void refresh() {
        if (!available()) return;
        attach(service.runtime.browser); attach(service.runtime.engine);
        service.runtime.publishUi(); applyTheme(service.runtime.uiDark); pushSafeInsets(); root.postDelayed(this::pushSafeInsets, 450); root.postDelayed(this::pushSafeInsets, 1200); applyBrowserLayout();
    }
    private void applyTheme(boolean dark) {
        pushSafeInsets();
        if (appliedDark != null && appliedDark == dark) return;
        appliedDark = dark;
        int colour = dark ? Color.rgb(11, 20, 29) : Color.rgb(242, 247, 250);
        root.setBackgroundColor(colour);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        int flags = getWindow().getDecorView().getSystemUiVisibility();
        int light = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        getWindow().getDecorView().setSystemUiVisibility(dark ? flags & ~light : flags | light);
    }
    private void applyBrowserLayout() {
        if (!available()) return;
        BridgeRuntime runtime = service.runtime;
        JSONObject layout = runtime.uiLayout;
        boolean visible = layout.optBoolean("visible");
        boolean useComputer="computer".equals(layout.optString("surface"));
        runtime.computer.setVisible(visible&&useComputer);
        if (!visible) {
            if (root.getChildAt(root.getChildCount() - 1) != runtime.engine) runtime.engine.bringToFront();
            if (runtime.browser.hasFocus()) {
                runtime.browser.clearFocus(); runtime.engine.requestFocus();
                ((InputMethodManager) getSystemService(INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(root.getWindowToken(), 0);
            }
            return;
        }
        double viewport = layout.optDouble("viewportWidth", 0);
        if (viewport <= 0 || runtime.engine.getWidth() <= 0) return;
        double scale = runtime.engine.getWidth() / viewport;
        int width = (int) Math.round(layout.optDouble("width") * scale), height = (int) Math.round(layout.optDouble("height") * scale);
        if (width < 1 || height < 1 || width > root.getWidth() * 2 || height > root.getHeight() * 2) return;
        FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(width, height);
        params.leftMargin = Math.max(0, (int) Math.round(layout.optDouble("left") * scale));
        params.topMargin = Math.max(0, (int) Math.round(layout.optDouble("top") * scale));
        View target=useComputer?runtime.computer.surface():runtime.browser;
        if(target.getParent()!=root)attach(target);
        FrameLayout.LayoutParams previous = (FrameLayout.LayoutParams) target.getLayoutParams();
        if (previous.width != params.width || previous.height != params.height || previous.leftMargin != params.leftMargin || previous.topMargin != params.topMargin) target.setLayoutParams(params);
        if (root.getChildAt(root.getChildCount() - 1) != target) target.bringToFront();
    }
    private void downloadRuntime(String requestedUrl) {
        if (service == null || service.runtime == null) return;
        if (runtimeDownloading) { service.runtime.toast("运行环境正在下载或校验"); return; }
        final BridgeRuntime rt = service.runtime;
        final String url = (requestedUrl == null || requestedUrl.isEmpty())
                ? "https://github.com/Wyun09/inkvoy/releases/download/v5.5.0/debian-arm64.tar.gz"
                : requestedUrl;
        runtimeDownloading = true;
        new Thread(() -> {
            File dir = new File(getFilesDir(), "runtime-images");
            if (!dir.isDirectory() && !dir.mkdirs()) {
                runtimeDownloading = false;
                emitRuntimeDownload(rt, "error", 0, 0, "无法创建下载目录");
                return;
            }
            File part = new File(dir, "debian-arm64.tar.gz.part");
            File target = new File(dir, "debian-arm64.tar.gz");
            emitRuntimeDownload(rt, "downloading", part.isFile() ? part.length() : 0, 0, null);
            HttpURLConnection connection = null;
            try {
                if (target.isFile() && target.length() > 600000000L) { importDownloadedRuntime(rt, target); return; }
                long existing = part.isFile() ? part.length() : 0L;
                connection = (HttpURLConnection) new URL(url).openConnection();
                connection.setConnectTimeout(20000);
                connection.setReadTimeout(60000);
                connection.setInstanceFollowRedirects(true);
                connection.setRequestProperty("User-Agent", "Inkvoy-Android/5.5.0");
                if (existing > 0) connection.setRequestProperty("Range", "bytes=" + existing + "-");
                int code = connection.getResponseCode();
                long total = connection.getContentLengthLong();
                if (code == 200) { existing = 0; if (part.exists() && !part.delete()) throw new IOException("无法清理旧下载"); }
                else if (code != 206) throw new IOException("下载失败 · HTTP " + code);
                if (code == 206 && total > 0) total += existing;
                long done = existing, last = 0;
                try (InputStream in = connection.getInputStream(); FileOutputStream out = new FileOutputStream(part, existing > 0)) {
                    byte[] buffer = new byte[131072];
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                        done += read;
                        long now = System.currentTimeMillis();
                        if (now - last > 700) { last = now; emitRuntimeDownload(rt, "downloading", done, total, null); }
                    }
                }
                emitRuntimeDownload(rt, "downloading", done, total > 0 ? total : done, null);
                if (part.length() < 1024) throw new IOException("下载内容不完整");
                if (target.exists() && !target.delete()) throw new IOException("无法替换旧运行环境文件");
                if (!part.renameTo(target)) {
                    try (InputStream in = new FileInputStream(part); OutputStream out = new FileOutputStream(target)) { byte[] copy = new byte[131072]; int n; while ((n = in.read(copy)) != -1) out.write(copy, 0, n); }
                    if (!part.delete()) part.deleteOnExit();
                }
                importDownloadedRuntime(rt, target);
            } catch (Exception error) {
                runtimeDownloading = false;
                String message = error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage();
                emitRuntimeDownload(rt, "error", 0, 0, message);
                final String detail = message;
                runOnUiThread(() -> rt.toast("运行环境下载失败：" + detail));
            } finally {
                if (connection != null) connection.disconnect();
            }
        }, "runtime-download").start();
    }
    private void importDownloadedRuntime(BridgeRuntime rt, File file) {
        emitRuntimeDownload(rt, "verifying", file.length(), file.length(), null);
        try {
            rt.studio.request("runtime.importPath", new JSONObject().put("path", file.getAbsolutePath()), (ok, value) -> runOnUiThread(() -> {
                runtimeDownloading = false;
                if (ok) { emitRuntimeDownload(rt, "done", file.length(), file.length(), null); rt.toast("运行环境已就绪"); }
                else {
                    String message = value instanceof JSONObject ? ((JSONObject) value).optString("message") : String.valueOf(value);
                    emitRuntimeDownload(rt, "error", 0, 0, message);
                    rt.toast("运行环境导入失败：" + message);
                }
            }));
        } catch (JSONException error) {
            runtimeDownloading = false;
            emitRuntimeDownload(rt, "error", 0, 0, "无法提交导入任务");
        }
    }
    private void emitRuntimeDownload(BridgeRuntime rt, String phase, long downloaded, long total, String error) {
        try {
            JSONObject value = new JSONObject().put("phase", phase).put("downloaded", downloaded).put("total", total);
            if (error != null) value.put("error", error);
            JSONObject event = new JSONObject().put("type", "runtime-download").put("value", value);
            runOnUiThread(() -> { if (available()) rt.engine.evaluateJavascript("AndroidEngine.nativeEvent(" + event + ")", null); });
        } catch (JSONException ignored) {}
    }

    private void handleAction(String action, JSONObject argument) {
        if (!available()) return;
        if(action.equals("fullscreen")){DisplayMode.fullscreen(this,argument.optBoolean("enabled",true));service.runtime.publishUi();return;}
        if(action.equals("accessibility-settings")){AccessSettings.request(this,action);return;}
        if(action.equals("notification-listener-settings")){try{startActivity(new Intent(android.provider.Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS));}catch(Exception e){service.runtime.toast("无法打开系统通知使用权设置");}return;}
        if(action.equals("auto-pip")){getSharedPreferences("studio-display",MODE_PRIVATE).edit().putBoolean("autoPip",argument.optBoolean("enabled",false)).apply();return;}
        if(action.equals("enter-pip")){enterMiniWindow();return;}
        if(action.equals("open-shizuku")){try{Intent si=getPackageManager().getLaunchIntentForPackage("moe.shizuku.privileged.api");if(si!=null)startActivity(si);else startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("https://shizuku.rikka.app/")));}catch(Exception e){service.runtime.toast("请安装 Shizuku 应用");}return;}
        if(action.equals("open-lsposed")){try{Intent li=getPackageManager().getLaunchIntentForPackage("org.lsposed.manager");if(li==null)li=getPackageManager().getLaunchIntentForPackage("org.lsposed.lspatch");if(li!=null)startActivity(li);else startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("https://github.com/LSPosed/LSPosed")));}catch(Exception e){service.runtime.toast("请安装 LSPosed 或 LSPatch");}return;}
        if(action.equals("open-lspatch")){try{Intent pi=getPackageManager().getLaunchIntentForPackage("org.lsposed.lspatch");if(pi!=null)startActivity(pi);else startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("https://github.com/LSPosed/LSPatch")));}catch(Exception e){service.runtime.toast("请安装 LSPatch 应用");}return;}
        if(action.equals("open-url")){String rawUrl=argument.optString("url","").trim();if(!rawUrl.isEmpty()){try{startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(rawUrl)));}catch(Exception e){service.runtime.toast("无法打开链接");}}return;}
        if(action.equals("import-image")){importProject=argument.optString("project");Intent picker=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true);try{startActivityForResult(picker,21);}catch(ActivityNotFoundException e){service.runtime.toast("系统图片选择器不可用");}return;}
        if(action.equals("onboarding-finish")){getSharedPreferences("studio-first-use",MODE_PRIVATE).edit().putBoolean("done",true).apply();return;}
        if(action.equals("onboarding-step")){int step=argument.optInt("step");if(step>=0&&step<4)getSharedPreferences("studio-first-use",MODE_PRIVATE).edit().putInt("step",step).apply();return;}
        if(action.equals("orientation")){try{DisplayMode.set(this,argument.optString("mode"));service.runtime.publishUi();}catch(IllegalArgumentException e){service.runtime.toast("不支持的屏幕方向");service.runtime.publishUi();}return;}
        if(action.equals("ui-scale")){int value=argument.optInt("value",90);if(value>=30&&value<=110&&value%10==0)getSharedPreferences("studio-display",MODE_PRIVATE).edit().putInt("scale",value).apply();return;}
        if(action.equals("account-usage")){try{startActivity(new Intent(Intent.ACTION_VIEW,android.net.Uri.parse("https://chatgpt.com/settings/usage")));}catch(ActivityNotFoundException e){service.runtime.toast("系统浏览器不可用");}return;}
        if(action.equals("import-plugin")){try{startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE),43);}catch(ActivityNotFoundException e){service.runtime.toast("系统文件选择器不可用");}return;}
        if(action.equals("runtime-import")){try{startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE),44);}catch(ActivityNotFoundException e){service.runtime.toast("系统文件选择器不可用");}return;}
        if(action.equals("runtime-download")){downloadRuntime(argument.optString("url"));return;}
        if(action.equals("runtime-packages")){try{startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("https://github.com/Wyun09/inkvoy/releases")));}catch(ActivityNotFoundException e){service.runtime.toast("请使用浏览器访问 github.com/Wyun09/inkvoy/releases");}return;}
        if(action.equals("account-auth")){String url=service.runtime.studio.accountAuthUrl();if(url!=null)try{startActivity(new Intent(Intent.ACTION_VIEW,android.net.Uri.parse(url)));}catch(ActivityNotFoundException e){service.runtime.toast("请安装可用的系统浏览器");}return;}
        if(action.equals("permission-files")||action.equals("permission-battery")||action.equals("permission-notifications")||action.equals("permission-app-settings")){AccessSettings.request(this,action);return;}
        if (action.equals("startupError")) {
            new AlertDialog.Builder(this).setTitle("界面初始化失败")
                .setMessage(argument.optString("message", "请重新载入界面。"))
                .setPositiveButton("重新载入", (dialog, which) -> { if (available()) service.runtime.reloadUi(); })
                .setNegativeButton("关闭提示", null).show();
            return;
        }
        if (action.equals("theme")) { applyTheme(argument.optBoolean("dark")); return; }
        if (action.equals("terminal-keyboard")) {
            service.runtime.engine.requestFocus();
            ((InputMethodManager)getSystemService(INPUT_METHOD_SERVICE)).showSoftInput(service.runtime.engine,InputMethodManager.SHOW_IMPLICIT);return;
        }
        if (action.equals("paste-terminal")) {
            ClipboardManager clipboard=(ClipboardManager)getSystemService(CLIPBOARD_SERVICE);
            if(clipboard.hasPrimaryClip()&&clipboard.getPrimaryClip()!=null){CharSequence value=clipboard.getPrimaryClip().getItemAt(0).coerceToText(this);if(value!=null)try{JSONObject event=new JSONObject().put("type","clipboard").put("text",value.toString().substring(0,Math.min(65536,value.length())));service.runtime.engine.evaluateJavascript("AndroidEngine.nativeEvent("+event+")",null);}catch(JSONException ignored){}}
            return;
        }
        if (action.equals("import-file")) {
            importProject=argument.optString("project");
            Intent picker=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true);
            try{startActivityForResult(picker,21);}catch(ActivityNotFoundException e){service.runtime.toast("系统文件选择器不可用");}return;
        }
        if (action.equals("export-file")) {
            exportSessionId=null;
            exportProject=argument.optString("project");exportPath=argument.optString("path");
            Intent picker=new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/octet-stream").addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE,new File(exportPath).getName());
            try{startActivityForResult(picker,22);}catch(ActivityNotFoundException e){service.runtime.toast("系统文件导出不可用");}return;
        }
        if(action.equals("export-chat")){
            exportSessionId=argument.optString("id");exportPath=null;exportProject=null;
            Intent picker=new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/json").addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE,"deepseek-session.json");
            try{startActivityForResult(picker,22);}catch(ActivityNotFoundException e){service.runtime.toast("系统文件导出不可用");}return;
        }
        if(action.equals("import-chat")){
            Intent picker=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE);
            try{startActivityForResult(picker,45);}catch(ActivityNotFoundException e){service.runtime.toast("系统文件选择器不可用");}return;
        }
        if (action.equals("open-link")) {
            String value=argument.optString("url");android.net.Uri url=android.net.Uri.parse(value);
            if(value.length()>4096||!("https".equalsIgnoreCase(url.getScheme())||"http".equalsIgnoreCase(url.getScheme()))||url.getHost()==null){service.runtime.toast("此链接无法打开");return;}
            service.runtime.engine.evaluateJavascript("AndroidEngine.computerOpen()",null);
            try{service.runtime.computer.ui(new JSONObject().put("action","open").put("url",value),(ok,result)->{});}catch(JSONException ignored){}return;
        }
        if (action.equals("copy-text")) {
            String text=argument.optString("text");if(text.length()>2097152){service.runtime.toast("复制内容超过限制");return;}
            ((ClipboardManager)getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("Inkvoy",text));service.runtime.toast("已复制");return;
        }
        if (action.equals("search-policy")) { service.runtime.setWebSearchDefault(argument.optBoolean("enabled")); return; }
        if (action.equals("reset-conversations")) { service.runtime.resetConversations(); return; }
        if (action.equals("agent-policy")) { service.runtime.setAgentStrict(argument.optBoolean("enabled", true)); return; }
        if (action.equals("task-cancel") || action.equals("task-retry") || action.equals("session-open") || action.equals("session-forget") || action.equals("task-result")) { service.runtime.taskAction(action, argument.optString("id")); return; }
        if (action.equals("start")) startForegroundService(new Intent(this, BridgeService.class));
        else if (action.equals("stop")) service.stopBridge();
        else if (action.equals("inspect")) service.runtime.inspectPage();
        else if (action.equals("test")) probe(argument.optBoolean("thinking"));
        else if (action.equals("copy")) copy(argument.optString("field"));
    }
    private void copy(String field) {
        if (!available()) return;
        String text, label; boolean sensitive = false;
        if (field.equals("url")) { text = "http://127.0.0.1:8787/v1"; label = "API 地址"; }
        else if (field.equals("model")) { text = "deepseek-web"; label = "模型名称"; }
        else if (field.equals("key")) { text = service.runtime.apiKey; label = "API 密钥"; sensitive = true; }
        else if (field.equals("config")) {
            try { text = new JSONObject().put("base_url", "http://127.0.0.1:8787/v1").put("model", "deepseek-web").put("api_key", service.runtime.apiKey).toString(2); }
            catch (JSONException e) { return; }
            label = "连接配置"; sensitive = true;
        } else if (field.equals("claude")) {
            try {
                JSONObject env = new JSONObject().put("ANTHROPIC_BASE_URL", "http://127.0.0.1:8787").put("ANTHROPIC_AUTH_TOKEN", service.runtime.apiKey)
                    .put("ANTHROPIC_MODEL", "deepseek-web").put("ANTHROPIC_DEFAULT_SONNET_MODEL", "deepseek-web")
                    .put("ANTHROPIC_DEFAULT_OPUS_MODEL", "deepseek-web").put("ANTHROPIC_DEFAULT_HAIKU_MODEL", "deepseek-web")
                    .put("CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS", "1");
                text = new JSONObject().put("env", env).toString(2);
            } catch (JSONException e) { return; }
            label = "Claude Code 配置"; sensitive = true;
        } else if (field.equals("diagnostics")) {
            try { text = service.runtime.diagnostics().toString(2); }
            catch (JSONException e) { return; }
            label = "诊断信息";
        } else return;
        ClipData clip = ClipData.newPlainText("DeepSeek 本机桥 " + label, text);
        if (sensitive) { PersistableBundle extras = new PersistableBundle(); extras.putBoolean("android.content.extra.IS_SENSITIVE", true); clip.getDescription().setExtras(extras); }
        ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(clip);
        service.runtime.toast("已复制" + label);
    }
    private void probe(boolean thinking) {
        if (!available()) return;
        final BridgeRuntime runtime = service.runtime;
        if (!runtime.running) { runtime.toast("请先启动本机服务"); return; }
        try { if (runtime.snapshot().optBoolean("busy") || runtime.probeRunning) { runtime.toast("当前请求处理中，请稍后再试"); return; } }
        catch (JSONException e) { return; }
        runtime.beginProbe();
        final String marker = thinking ? "ANDROID_THINK_OK" : "ANDROID_BRIDGE_OK";
        new Thread(() -> {
            boolean passed = false; int reasoningChars = 0; String message;
            HttpURLConnection http = null;
            try {
                http = (HttpURLConnection) new URL("http://127.0.0.1:8787/v1/chat/completions").openConnection();
                http.setConnectTimeout(5000); http.setReadTimeout(610000); http.setRequestProperty("Authorization", "Bearer " + runtime.apiKey);
                http.setRequestMethod("POST"); http.setDoOutput(true); http.setRequestProperty("Content-Type", "application/json");
                JSONObject request = new JSONObject().put("model", "deepseek-web").put("stream", false).put("messages", new JSONArray().put(new JSONObject().put("role", "user").put("content", "只回复 " + marker)));
                request.put("web_search", false);
                if (thinking) request.put("thinking", new JSONObject().put("type", "enabled"));
                byte[] body = request.toString().getBytes(StandardCharsets.UTF_8);
                http.setFixedLengthStreamingMode(body.length); try (OutputStream out = http.getOutputStream()) { out.write(body); }
                int code = http.getResponseCode(); InputStream input = code >= 400 ? http.getErrorStream() : http.getInputStream();
                if (input == null) throw new IOException("接口没有返回可读取的结果");
                ByteArrayOutputStream bytes = new ByteArrayOutputStream(); byte[] buffer = new byte[8192];
                try (InputStream stream = input) { int count; while ((count = stream.read(buffer)) >= 0) { if (bytes.size() + count > 1024 * 1024) throw new IOException("测试结果超过读取上限"); bytes.write(buffer, 0, count); } }
                JSONObject result = new JSONObject(new String(bytes.toByteArray(), StandardCharsets.UTF_8));
                if (result.has("error")) message = result.getJSONObject("error").optString("message", "接口测试失败");
                else {
                    JSONObject answer = result.getJSONArray("choices").getJSONObject(0).getJSONObject("message");
                    reasoningChars = answer.optString("reasoning_content").length();
                    passed = marker.equals(answer.optString("content").trim()) && (!thinking || reasoningChars > 0);
                    message = passed ? thinking ? "思考开关已开启，真实网页返回了独立思考内容和正确测试回复。" : "真实 DeepSeek 网页调用通过，返回 ANDROID_BRIDGE_OK。"
                        : thinking && reasoningChars == 0 ? "网页已回复，但没有返回可读取的思考内容。请重新检测思考开关。" : "网页返回的测试内容不符合预期，请检查网页后重试。";
                }
            } catch (Exception error) { message = "测试未通过：" + (error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage()); }
            finally { if (http != null) http.disconnect(); }
            final boolean ok = passed; final int chars = reasoningChars; final String detail = message;
            new Handler(Looper.getMainLooper()).post(() -> runtime.finishProbe(thinking, ok, detail, chars));
        }, "bridge-local-probe").start();
    }
    @Override public void onBackPressed() {
        if (!available() || !service.runtime.ready) { super.onBackPressed(); return; }
        service.runtime.engine.evaluateJavascript("BridgeDashboard.back()", result -> { if (!"true".equals(result)) finish(); });
    }
    @Override protected void onSaveInstanceState(Bundle state){super.onSaveInstanceState(state);state.putString("importProject",importProject);state.putString("exportProject",exportProject);state.putString("exportPath",exportPath);state.putString("exportSessionId",exportSessionId);}
    @Override protected void onActivityResult(int request,int result,Intent data){super.onActivityResult(request,result,data);if(result!=RESULT_OK||data==null||!available())return;
        if(request==21&&importProject!=null){if(data.getClipData()!=null){for(int i=0;i<Math.min(8,data.getClipData().getItemCount());i++)service.runtime.studio.importFile(data.getClipData().getItemAt(i).getUri(),importProject);}else if(data.getData()!=null)service.runtime.studio.importFile(data.getData(),importProject);return;}
        if(data.getData()==null)return;
        if(request==43){service.runtime.studio.importPlugin(data.getData());return;}
        if(request==44){try{service.runtime.studio.request("runtime.import",new JSONObject().put("uri",data.getData().toString()),(ok,value)->runOnUiThread(()->{if(available())service.runtime.toast(ok?"工具包已校验，可在工具页初始化环境":"导入未完成："+(value instanceof JSONObject?((JSONObject)value).optString("message"):String.valueOf(value)));}));}catch(JSONException e){service.runtime.toast("无法读取工具包地址");}return;}
        if(request==45){
            final Uri picked=data.getData();
            new Thread(()->{
                try(InputStream in=getContentResolver().openInputStream(picked);ByteArrayOutputStream buf=new ByteArrayOutputStream()){
                    if(in==null)throw new IOException("无法打开所选文件");
                    byte[] chunk=new byte[8192];int n;int total=0;
                    while((n=in.read(chunk))>0){
                        total+=n;if(total>16*1024*1024)throw new IOException("会话文件超过 16 MB 限制");
                        buf.write(chunk,0,n);
                    }
                    final String jsonText=new String(buf.toByteArray(),StandardCharsets.UTF_8);
                    runOnUiThread(()->{if(available())service.runtime.engine.evaluateJavascript("window.AndroidEngine&&AndroidEngine.importChatSession("+JSONObject.quote(jsonText)+")",null);});
                }catch(Exception e){
                    runOnUiThread(()->{if(available())service.runtime.toast("导入会话失败："+(e.getMessage()!=null?e.getMessage():"读取错误"));});
                }
            },"inkvoy-import-chat").start();
            return;
        }
        if(request==22&&exportSessionId!=null)service.runtime.exportClientSession(data.getData(),exportSessionId);
        else if(request==22&&exportProject!=null&&exportPath!=null)service.runtime.studio.exportFile(data.getData(),exportProject,exportPath);
    }
    @Override protected void onResume() { super.onResume(); if (available()) {service.runtime.resumeWebviews();service.runtime.refreshPermissions();service.runtime.publishUi();service.runtime.inspectPage();} }
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] results){super.onRequestPermissionsResult(request,permissions,results);if(available())service.runtime.refreshPermissions();}
    @Override protected void onDestroy() {
        if (available()) {
            service.runtime.onChange = null; service.runtime.onLayout = null; service.runtime.uiHost = null; service.runtime.detachContext();
            if (service.runtime.browser.getParent() instanceof ViewGroup) ((ViewGroup) service.runtime.browser.getParent()).removeView(service.runtime.browser);
            if (service.runtime.engine.getParent() instanceof ViewGroup) ((ViewGroup) service.runtime.engine.getParent()).removeView(service.runtime.engine);
        }
        if (bound) unbindService(connection);
        super.onDestroy();
    }

    private void syncWindowModeToWeb(boolean isPip, boolean isMulti) {
        if (root == null) return;
        root.post(() -> {
            if (!available()) return;
            String js = "if(document.body){document.body.classList.toggle('is-pip'," + (isPip ? "true" : "false")
                    + ");document.body.classList.toggle('is-mini-window'," + ((isMulti && !isPip) ? "true" : "false")
                    + ");}window.dispatchEvent(new Event('resize'));";
            service.runtime.engine.evaluateJavascript(js, null);
            applyBrowserLayout();
        });
    }

    private void enterMiniWindow() {
        if (Build.VERSION.SDK_INT >= 26) {
            try {
                boolean isLandscape = getResources().getConfiguration().orientation == android.content.res.Configuration.ORIENTATION_LANDSCAPE;
                android.util.Rational ratio = isLandscape ? new android.util.Rational(16, 10) : new android.util.Rational(3, 4);
                android.app.PictureInPictureParams params = new android.app.PictureInPictureParams.Builder()
                        .setAspectRatio(ratio)
                        .build();
                enterPictureInPictureMode(params);
            } catch (Exception e) {
                if (available()) service.runtime.toast("当前系统不支持画中画小窗");
            }
        } else if (available()) {
            service.runtime.toast("画中画小窗需要 Android 8.0 及以上");
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean isInPictureInPictureMode, android.content.res.Configuration newConfig) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        boolean isMulti = Build.VERSION.SDK_INT >= 24 && isInMultiWindowMode();
        syncWindowModeToWeb(isInPictureInPictureMode, isMulti);
    }

    @Override
    public void onMultiWindowModeChanged(boolean isInMultiWindowMode, android.content.res.Configuration newConfig) {
        super.onMultiWindowModeChanged(isInMultiWindowMode, newConfig);
        boolean isPip = Build.VERSION.SDK_INT >= 26 && isInPictureInPictureMode();
        syncWindowModeToWeb(isPip, isInMultiWindowMode);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent == null) return;
        boolean assist = Intent.ACTION_ASSIST.equals(intent.getAction()) || intent.getBooleanExtra("inkvoy_assist_screen", false);
        if (assist && available()) {
            try {
                String pkg = intent.getStringExtra("inkvoy_assist_pkg");
                JSONObject value = new JSONObject().put("pkg", pkg == null ? "" : pkg);
                JSONObject event = new JSONObject().put("type", "assist-screen").put("value", value);
                runOnUiThread(() -> {
                    if (available()) service.runtime.engine.evaluateJavascript("AndroidEngine.nativeEvent(" + event + ")", null);
                });
            } catch (Exception ignored) {}
        }
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (Build.VERSION.SDK_INT >= 26 && getSharedPreferences("studio-display", MODE_PRIVATE).getBoolean("autoPip", false)) {
            enterMiniWindow();
        }
    }

}
