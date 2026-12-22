package io.github.deepseekbridge;

import android.content.*;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.database.Cursor;
import android.provider.OpenableColumns;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.system.Os;
import android.system.OsConstants;
import android.util.Base64;
import com.termux.terminal.JNI;
import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;

/** Real local execution backend, reachable exclusively from the packaged WebView. */
public final class StudioRuntime {
    public interface Events{void event(JSONObject event);}
    public interface Reply{void done(boolean ok,Object value);}
    public interface BrowserTool{JSONObject run(String id,JSONObject args)throws Exception;void cancel();}
    public BrowserTool browserTool;
    private final Context context;
    private final Events events;
    private final ExecutorService workers=Executors.newFixedThreadPool(4);
    private final ExecutorService extensionControl=Executors.newSingleThreadExecutor();
    private final ScheduledExecutorService processCleanup=Executors.newSingleThreadScheduledExecutor();
    private final Map<String,Command> commands=new ConcurrentHashMap<>();
    private final Map<String,Pty> terminals=new ConcurrentHashMap<>();
    private final Map<String,int[]> lastAppCaptureFp=new ConcurrentHashMap<>();
    private final RuntimeInstaller installer;
    public final ProjectFiles files;
    public final ChatMedia media;
    private volatile ExtensionHub extensions;
    private volatile OpenAiAccounts accounts;
    private final ManagedTasks managed;
    private final FileRevisions revisions;
    private volatile ToolJournal journal;
    private volatile boolean closed,bootVerified;
    private final java.util.concurrent.atomic.AtomicInteger work=new java.util.concurrent.atomic.AtomicInteger();
    public StudioRuntime(Context context,Events events){this.context=context;this.events=events;media=new ChatMedia(context);files=new ProjectFiles(new File(context.getFilesDir(),"projects"));revisions=new FileRevisions(files,new File(context.getFilesDir(),"file-revisions"));installer=new RuntimeInstaller(context,s->emit("runtime",s));managed=new ManagedTasks(this::launchManaged,this::managedChanged);}
    synchronized OpenAiAccounts accounts()throws IOException{if(closed)throw new IOException("运行时已关闭");if(accounts==null)accounts=new OpenAiAccounts(context,this::event);return accounts;}
    private synchronized ExtensionHub extensions()throws IOException{if(closed)throw new IOException("运行时已关闭");if(extensions==null)extensions=new ExtensionHub(context,this::launchExtension,this::event);return extensions;}
    String accountAuthUrl(){OpenAiAccounts value=accounts;return value==null?null:value.pendingUrl();}
    private synchronized ToolJournal journal()throws IOException{if(closed)throw new IOException("运行时已关闭");if(journal==null)journal=new ToolJournal(context);return journal;}
    private void emit(String type,Object value){try{events.event(new JSONObject().put("type",type).put("value",value));}catch(JSONException ignored){}}
    private void event(JSONObject value){events.event(value);}
    public void request(String operation,JSONObject args,Reply reply){
        if(closed){reply.done(false,error("运行时已关闭"));return;}
        if(operation.equals("command.cancel")||operation.equals("runtime.status")) {
            try{reply.done(true,handle(operation,args));}catch(Exception e){reply.done(false,error(e.getMessage()));}return;
        }
        if(operation.equals("extension.session")||operation.equals("extension.disconnect")||operation.equals("extension.cancel")){extensionControl.submit(()->{try{reply.done(true,extensions().handle(operation,args));}catch(Exception e){reply.done(false,error(e.getMessage()));}});return;}
        boolean tracked=operation.equals("runtime.ensure")||operation.equals("runtime.import")||operation.equals("runtime.test")||operation.equals("tool.execute")||operation.equals("terminal.open");
        workers.submit(()->{if(tracked){work.incrementAndGet();emit("work",work.get()+managed.activeCount());}try{if(closed)throw new IOException("运行时已停止，排队操作未执行");reply.done(true,handle(operation,args));}catch(Throwable e){reply.done(false,error(e.getMessage()==null?e.getClass().getSimpleName():e.getMessage()));}finally{if(tracked){work.decrementAndGet();emit("work",work.get()+managed.activeCount());}}});
    }
    private static JSONObject error(String message){JSONObject j=new JSONObject();try{j.put("message",message);}catch(JSONException ignored){}return j;}
    private Object handle(String operation,JSONObject a)throws Exception{
        String project=a.optString("project");
        if(operation.equals("extension.tool.begin")){extensions().server(a.getString("server"));files.project(project);JSONObject key=new JSONObject().put("server",a.getString("server")).put("project",project).put("name",a.getString("name")).put("args",a.getJSONObject("args"));JSONObject cached=journal().claim(a.getString("id"),canonical(key));if(cached!=null)return new JSONObject().put("cached",true).put("value",cached);journal().running(a.getString("id"));return new JSONObject().put("claimed",true);}
        if(operation.equals("extension.tool.finish")){JSONObject result=a.getJSONObject("result");if(result.toString().length()>524288)throw new IOException("MCP 工具结果超过 512 KB");journal().finish(a.getString("id"),result);return result;}
        if(operation.equals("network.status"))return NetworkSettings.config(context);
        if(operation.equals("network.save"))return NetworkSettings.configure(context,a);
        if(operation.equals("network.test"))return NetworkSettings.diagnose(context);
        if(operation.equals("device.status"))return AppControlService.status(context);
        if(operation.equals("notification.status"))return NotificationBridgeService.status(context);
        if(operation.equals("notification.list"))return NotificationBridgeService.list(context,a.optString("package",""),a.optString("query",""),a.optInt("limit",15));
        if(operation.equals("notification.otp"))return NotificationBridgeService.latestOtp(context,a.optInt("max_age_seconds",300));
        if(operation.equals("device.apps"))return AppControlService.applications(context);
        if(operation.equals("device.configure"))return AppControlService.configure(context,a.getJSONArray("packages"));
        if(operation.equals("device.arm")||operation.equals("device.pause")){JSONObject state=AppControlService.setArmed(context,operation.equals("device.arm"));emit("device",state);return state;}
        if(operation.equals("shizuku.status"))return shizukuStatus();
        if(operation.equals("shizuku.request"))return ShizukuBridge.requestPermission(context);
        if(operation.equals("shizuku.exec"))return shizukuExec(a.getString("command"));
        if(operation.equals("lsposed.status")||operation.equals("lsp.status"))return lsposedStatus();
        if(operation.equals("hub.fetch"))return hubFetch(a.getString("url"));
        if(operation.startsWith("account."))return accounts().handle(operation,a);
        if(operation.equals("extension.import"))return extensions().importServers(a.getJSONArray("servers"));
        if(operation.startsWith("extension.")||operation.startsWith("plugin."))return extensions().handle(operation,a);
        switch(operation){
            case "project.ensure":files.project(project);return true;
            case "runtime.status":return hostRuntimeStatus();
            case "runtime.import":{Uri uri=Uri.parse(a.getString("uri"));if(!"content".equals(uri.getScheme()))throw new IOException("请使用系统文件选择器导入工具包");try(InputStream input=context.getContentResolver().openInputStream(uri)){if(input==null)throw new IOException("无法读取所选工具包");return installer.importImage(input);}}
            case "runtime.importPath":{File image=new File(a.getString("path"));if(!image.isFile())throw new IOException("运行环境文件不存在");try(InputStream input=new FileInputStream(image)){return installer.importImage(input);}}
            case "runtime.ensure":ensure(project);return installer.status();
            case "runtime.test":ensure(project);return selfTest(project);
            case "file.list":return files.list(project,a.optString("path"));
            case "file.read":return files.read(project,a.getString("path"),a.optInt("offset"),a.optInt("limit",65536));
            case "file.attachment":return media.attach(files.resolve(project,a.getString("path")),project,a.getString("path"));
            case "media.data":return media.data(a.getString("id"));
            case "media.mcp":{String raw=a.getString("data"),mime=a.getString("mime");if(raw.length()>2400000)throw new IOException("MCP 图片超过本次传输限制");String suffix=mime.equals("image/png")?".png":mime.equals("image/jpeg")?".jpg":mime.equals("image/webp")?".webp":null;if(suffix==null)throw new IOException("MCP 图片格式不受支持");byte[] bytes=Base64.decode(raw,Base64.DEFAULT);String path=".studio/mcp-images/"+UUID.randomUUID()+suffix;File target=files.resolve(project,path);if(!target.getParentFile().isDirectory()&&!target.getParentFile().mkdirs())throw new IOException("图片目录不可用");try{try(OutputStream out=new FileOutputStream(target)){out.write(bytes);}JSONObject value=media.attach(target,project,path);if(!value.optBoolean("image"))throw new IOException("MCP 返回的图片无法解码");return value;}catch(Exception e){target.delete();throw e;}}
            case "file.write":return revisions.write(project,a.getString("path"),a.getString("content"));
            case "file.change":return revisions.get(project,a.getString("id"));
            case "file.revert":return revisions.revert(project,a.getString("id"));
            case "file.search":return files.search(project,a.optString("path"),a.getString("query"));
            case "file.mkdir":return files.mkdir(project,a.getString("path"));
            case "file.delete":return files.delete(project,a.getString("path"));
            case "file.rename":return files.rename(project,a.getString("from"),a.getString("to"));
            case "file.zip_list":return zipList(files.resolve(project,a.getString("path")));
            case "file.unzip":return unzipFile(project,a.getString("path"),a.optString("dest",""));
            case "command.cancel":{String id=a.getString("id");journal().cancel(id);AppControlService.cancel(id);Command c=commands.get(id);if(c!=null)c.cancel();managed.cancelStart(id);if(browserTool!=null)browserTool.cancel();return new JSONObject().put("cancelled",true);}
            case "process.list":return managed.list(project,a.optBoolean("logs"));
            case "process.status":return managed.status(project,a.getString("id"));
            case "process.stop":return managed.stop(project,a.getString("id"));
            case "terminal.open":return openTerminal(project,a.optInt("rows",24),a.optInt("cols",80));
            case "terminal.list":{JSONArray list=new JSONArray();for(Pty t:terminals.values())if(t.project.equals(project))list.put(new JSONObject().put("id",t.id).put("exited",t.exited));return new JSONObject().put("sessions",list);}
            case "terminal.attach":{Pty t=terminal(a);synchronized(t){String buffer=Base64.encodeToString(t.pending.toByteArray(),Base64.NO_WRAP);boolean truncated=t.pendingTruncated;t.pending.reset();t.pendingTruncated=false;t.attached=true;return new JSONObject().put("buffer",buffer).put("truncated",truncated).put("exited",t.exited).put("exitCode",t.exitCode);}}
            case "terminal.input":{Pty t=terminal(a);byte[] input=a.getString("data").getBytes(StandardCharsets.UTF_8);if(input.length>65536)throw new IOException("Terminal input exceeds 64 KiB");synchronized(t){if(t.exited)throw new IOException("终端已退出");t.output.write(input);t.output.flush();}return true;}
            case "terminal.resize":{Pty t=terminal(a);if(!t.exited)JNI.setPtyWindowSize(t.fd,Math.max(2,Math.min(300,a.optInt("rows",24))),Math.max(10,Math.min(500,a.optInt("cols",80))),0,0);return true;}
            case "terminal.close":{Pty t=terminals.remove(a.getString("id"));if(t!=null)t.close();return true;}
            case "tool.execute":return tool(a);
            default:throw new IOException("Unknown local operation");
        }
    }
    private boolean useIsolatedImage(){
        JSONObject st=installer.status();
        return st.optBoolean("installed")&&installer.root()!=null&&installer.root().isDirectory();
    }
    private String resolveHostShell(){
        return "/system/bin/sh";
    }
    private JSONObject hostRuntimeStatus()throws JSONException{
        boolean isolated=useIsolatedImage();
        String shell=resolveHostShell();
        JSONObject base=installer.status();
        File toolchain=isolated?null:HostToolchain.resolveToolchainDir(context,null);
        base.put("mode",isolated?"local-debian":"host-direct");
        base.put("ready",true);
        base.put("installed",true);
        base.put("imageRequired",false);
        base.put("shell",shell);
        base.put("phase","ready");
        base.remove("error");
        base.remove("errorCode");
        if(!isolated){
            base.put("toolchain",toolchain!=null?toolchain.getAbsolutePath():"");
            base.put("tools",HostToolchain.detectAvailableTools(toolchain));
        }
        base.put("message",isolated
                ?"本机 Debian 环境已就绪"
                :(toolchain!=null
                    ?"本机直连运行环境已就绪（"+shell+" · linker64 自动代理："+toolchain.getName()+"）"
                    :"本机直连运行环境已就绪（"+shell+"），无需下载隔离镜像"));
        return base;
    }
    private synchronized void ensure(String project)throws Exception{
        files.project(project);
        if(!useIsolatedImage()){
            bootVerified=true;
            return;
        }
        installer.ensure();if(bootVerified)return;
        try{configureDns();JSONObject result=command("bootstrap-"+UUID.randomUUID(),project,"test -d /workspace && test -r /etc/os-release && printf 'STUDIO_BOOT_OK\n'", "",30);if(result.optInt("exitCode",-1)!=0||!result.optString("stdout").contains("STUDIO_BOOT_OK"))throw new IOException("Debian 启动失败（exit="+result.optInt("exitCode",-1)+"）："+result.optString("stderr"));bootVerified=true;installer.booted();}
        catch(Exception e){installer.setError(e.getMessage());throw e;}
    }
    private void configureDns()throws IOException{
        StringBuilder dns=new StringBuilder();
        try{android.net.ConnectivityManager connectivity=(android.net.ConnectivityManager)context.getSystemService(Context.CONNECTIVITY_SERVICE);android.net.LinkProperties link=connectivity.getLinkProperties(connectivity.getActiveNetwork());if(link!=null)for(java.net.InetAddress address:link.getDnsServers()){String ip=address.getHostAddress();if(ip!=null){int zone=ip.indexOf('%');if(zone>=0)ip=ip.substring(0,zone);if(ip.matches("[0-9a-fA-F:.]+"))dns.append("nameserver ").append(ip).append('\n');}}}catch(Exception ignored){}
        if(dns.length()==0)dns.append("nameserver 1.1.1.1\nnameserver 8.8.8.8\n");
        try(FileOutputStream out=new FileOutputStream(new File(installer.root(),"etc/resolv.conf"))){out.write(dns.toString().getBytes(StandardCharsets.US_ASCII));}
    }
    private Object tool(JSONObject a)throws Exception{
        String id=a.getString("id"),project=a.getString("project"),name=a.getString("name");JSONObject args=a.getJSONObject("args");
        JSONObject fingerprint=new JSONObject().put("project",project).put("name",name).put("args",args);
        // Canonical keys avoid changing a request's identity across JSON serialization.
        JSONObject cached=journal().claim(id,canonical(fingerprint));if(cached!=null)return cached;
        JSONObject result;
        try{journal().running(id);if(journal().cancelled(id))throw new IOException("工具在执行前已取消");switch(name){
            case "process":result=managedTool(id,project,args);break;
            case "terminal":ensure(project);result=command(id,project,args.getString("command"),args.optString("cwd"),args.optInt("timeout_seconds",120));break;
            case "read_file":result=files.read(project,args.getString("path"),args.optInt("offset"),args.optInt("limit",65536));break;
            case "write_file":result=revisions.write(project,args.getString("path"),args.getString("content"));break;
            case "list_files":result=files.list(project,args.optString("path"));break;
            case "search_files":result=files.search(project,args.optString("path"),args.getString("query"));break;
            case "view_image":{JSONObject attachment=media.attach(files.resolve(project,args.getString("path")),project,args.getString("path"));if(!attachment.optBoolean("image"))throw new IOException("文件不是可解码的图片");result=new JSONObject().put("ok",true).put("attachment",attachment).put("notice","图片像素将在下一次模型请求中作为图像消息提供");break;}
            case "app_control":{result=attachAppCapture(project,AppControlService.tool(context,id,args),args);break;}
            case "device_notifications":{result=NotificationBridgeService.tool(context,args);break;}
            case "virtual_display":{result=attachAppCapture(project,VirtualDisplayController.tool(context,args),args);break;}
            case "browser":if(browserTool==null)throw new IOException("AI 浏览器尚未就绪");result=browserTool.run(id,args);break;
            default:throw new IOException("Unknown built-in tool");
        }if(!result.has("ok"))result.put("ok",true);}catch(Exception e){result=new JSONObject().put("ok",false).put("error",e.getMessage()==null?"工具执行已中断":e.getMessage());}
        if(result.toString().getBytes(StandardCharsets.UTF_8).length>524288){for(String key:new String[]{"stdout","stderr"})if(result.has(key)){String value=result.optString(key);result.put(key,value.substring(0,Math.min(16384,value.length())));}result.put("truncated",true);}
        journal().finish(id,result);return result;
    }
    private static int[] computeCaptureFingerprint(Bitmap bmp){
        Bitmap tiny=Bitmap.createScaledBitmap(bmp,16,16,true);
        int[] px=new int[256];
        tiny.getPixels(px,0,16,0,0,16,16);
        if(tiny!=bmp)tiny.recycle();
        return px;
    }
    private static double computeCaptureDiffPercent(int[] a,int[] b){
        if(a==null||b==null||a.length!=b.length)return 100.0;
        long total=0;
        for(int i=0;i<a.length;i++){
            int p1=a[i],p2=b[i];
            total+=Math.abs(((p1>>16)&0xff)-((p2>>16)&0xff));
            total+=Math.abs(((p1>>8)&0xff)-((p2>>8)&0xff));
            total+=Math.abs((p1&0xff)-(p2&0xff));
        }
        return (total*100.0)/(a.length*3.0*255.0);
    }
    JSONObject attachAppCapture(String project,JSONObject result,JSONObject args)throws Exception{
        String capture=result.optString("captureFile");result.remove("captureFile");
        boolean skipDedupe=result.optBoolean("skipDedupe",false);result.remove("skipDedupe");
        if(capture.isEmpty())return result;
        File image=new File(capture);
        boolean dataSaver=args==null||args.optBoolean("data_saver",true);
        boolean forceFull=args!=null&&args.optBoolean("force_full",false);
        int maxEdge=args!=null?Math.max(360,Math.min(1920,args.optInt("max_edge",720))):720;
        int quality=args!=null?Math.max(30,Math.min(95,args.optInt("quality",68))):68;
        String ext=(capture.endsWith(".jpg")||capture.endsWith(".jpeg"))?".jpg":(dataSaver&&!skipDedupe?".jpg":".png");
        String path="captures/app-"+UUID.randomUUID()+ext;
        File saved=files.resolve(project,path);
        boolean committed=false;
        try{
            File parent=saved.getParentFile();if(!parent.isDirectory()&&!parent.mkdirs())throw new IOException("无法创建项目截图目录");
            long origBytes=image.length();
            if(dataSaver&&!skipDedupe){
                Bitmap bmp=BitmapFactory.decodeFile(image.getPath());
                if(bmp!=null){
                    Bitmap outBmp=bmp;
                    try{
                        int[] fp=computeCaptureFingerprint(bmp);
                        int[] prev=lastAppCaptureFp.get(project);
                        if(!forceFull&&prev!=null){
                            double diffPct=computeCaptureDiffPercent(prev,fp);
                            if(diffPct<1.2){
                                result.put("unchanged",true);
                                result.put("diffPercent",Math.round(diffPct*100.0)/100.0);
                                result.put("bytesSaved",origBytes);
                                result.put("notice","画面与上一次截屏几乎无变化（差异 "+String.format(Locale.US,"%.2f",diffPct)+"%），已跳过重复传图以节省流量与 Token；如需强制重传可传 force_full=true");
                                return result;
                            }
                        }
                        lastAppCaptureFp.put(project,fp);
                        int w=bmp.getWidth(),h=bmp.getHeight();
                        int longest=Math.max(w,h);
                        if(longest>maxEdge&&longest>0){
                            float ratio=(float)maxEdge/(float)longest;
                            outBmp=Bitmap.createScaledBitmap(bmp,Math.max(1,Math.round(w*ratio)),Math.max(1,Math.round(h*ratio)),true);
                        }
                        try(FileOutputStream fos=new FileOutputStream(saved)){
                            outBmp.compress(Bitmap.CompressFormat.JPEG,quality,fos);
                        }
                        long optBytes=saved.length();
                        result.put("dataSaverApplied",true);
                        result.put("originalBytes",origBytes);
                        result.put("compressedBytes",optBytes);
                        if(origBytes>0&&optBytes<origBytes){
                            result.put("savedPercent",Math.round((origBytes-optBytes)*100.0/origBytes));
                        }
                        result.put("attachment",media.attach(saved,project,path));
                        committed=true;
                        return result;
                    }finally{
                        if(outBmp!=bmp)outBmp.recycle();
                        bmp.recycle();
                    }
                }
            }
            java.nio.file.Files.copy(image.toPath(),saved.toPath());
            result.put("attachment",media.attach(saved,project,path));
            committed=true;
            return result;
        }finally{image.delete();if(!committed&&saved.exists())saved.delete();}
    }
    private void managedChanged(){emit("work",work.get()+managed.activeCount());emit("process",true);}
    private JSONObject managedTool(String id,String project,JSONObject args)throws Exception{
        switch(args.getString("action")){
            case "start":ensure(project);if(journal().cancelled(id))throw new IOException("常驻任务在启动前已取消");return managed.start(id,project,args);
            case "list":return managed.list(project);
            case "status":return managed.status(project,args.getString("id"));
            case "stop":return managed.stop(project,args.getString("id"));
            default:throw new IOException("Unknown process action");
        }
    }
    private ManagedTasks.Child launchManaged(String project,String command,String cwd)throws Exception{
        File projectDir=files.project(project);
        List<String> args=argv(project,cwd,false,command);String[] env=environment(projectDir).entrySet().stream().map(e->e.getKey()+"="+e.getValue()).toArray(String[]::new);
        int[] spawned=NativePty.spawnPiped(args.get(0),files.project(project).getPath(),args.toArray(new String[0]),env);final int pid=spawned[0];
        final ParcelFileDescriptor outFd=ParcelFileDescriptor.adoptFd(spawned[1]),errFd=ParcelFileDescriptor.adoptFd(spawned[2]);
        final InputStream out=new ParcelFileDescriptor.AutoCloseInputStream(outFd),err=new ParcelFileDescriptor.AutoCloseInputStream(errFd);
        return new ManagedTasks.Child(){volatile boolean reaped;public InputStream stdout(){return out;}public InputStream stderr(){return err;}public int pid(){return pid;}public int await(){int code=JNI.waitFor(pid);reaped=true;return code;}public void stop(boolean force){if(reaped)return;int signal=force?OsConstants.SIGKILL:OsConstants.SIGQUIT;try{Os.kill(force?-pid:pid,signal);}catch(Exception ignored){}if(force)try{Os.kill(pid,signal);}catch(Exception ignored){}}};
    }
    private static String quoteShell(String text){return "'"+text.replace("'","'\\''")+"'";}
    private ExtensionHub.Child launchExtension(String project,JSONObject config)throws Exception{
        File projectDir = files.project(project);
        boolean isolated = useIsolatedImage();
        if (isolated) ensure(project);
        String commandText;
        if (isolated) {
            StringBuilder command = new StringBuilder();
            JSONObject variables = config.optJSONObject("env");
            command.append("exec env");
            if (variables != null) {
                for (Iterator<String> keys = variables.keys(); keys.hasNext();) {
                    String key = keys.next();
                    command.append(' ').append(quoteShell(key + "=" + variables.getString(key)));
                }
            }
            command.append(' ').append(quoteShell(config.getString("command")));
            JSONArray arguments = config.optJSONArray("args");
            if (arguments != null) {
                for (int i = 0; i < arguments.length(); i++) {
                    command.append(' ').append(quoteShell(arguments.getString(i)));
                }
            }
            commandText = command.toString();
        } else {
            commandText = HostToolchain.buildMcpExecCommand(context, projectDir, config);
        }
        List<String> args = argv(project, "", false, commandText);
        String[] env = environment(projectDir).entrySet().stream().map(e -> e.getKey() + "=" + e.getValue()).toArray(String[]::new);
        int[] child = NativePty.spawnStdio(args.get(0), files.project(project).getPath(), args.toArray(new String[0]), env);
        InputStream stdout=new ParcelFileDescriptor.AutoCloseInputStream(ParcelFileDescriptor.adoptFd(child[1])),stderr=new ParcelFileDescriptor.AutoCloseInputStream(ParcelFileDescriptor.adoptFd(child[2]));OutputStream stdin=new ParcelFileDescriptor.AutoCloseOutputStream(ParcelFileDescriptor.adoptFd(child[3]));
        return new ExtensionHub.Child(){volatile boolean exited;public InputStream stdout(){return stdout;}public InputStream stderr(){return stderr;}public OutputStream stdin(){return stdin;}public int await(){int code=JNI.waitFor(child[0]);exited=true;return code;}public void stop(){if(!exited){try{Os.kill(child[0],OsConstants.SIGQUIT);}catch(Exception ignored){}processCleanup.schedule(()->{try{if(!exited){Os.kill(-child[0],OsConstants.SIGKILL);Os.kill(child[0],OsConstants.SIGKILL);}}catch(Exception ignored){}},250,TimeUnit.MILLISECONDS);}try{stdin.close();}catch(Exception ignored){}}};
    }
    public void importPlugin(Uri uri){workers.submit(()->{try{event(new JSONObject().put("type","plugin-import").put("value",ExtensionImports.fromUri(context,extensions(),uri)));}catch(Exception e){try{event(new JSONObject().put("type","plugin-import").put("error",e.getMessage()));}catch(JSONException ignored){}}});}
    private static String canonical(Object value)throws JSONException{if(value instanceof JSONObject){JSONObject object=(JSONObject)value;List<String> keys=new ArrayList<>();object.keys().forEachRemaining(keys::add);Collections.sort(keys);StringBuilder out=new StringBuilder("{");for(String key:keys){if(out.length()>1)out.append(',');out.append(JSONObject.quote(key)).append(':').append(canonical(object.get(key)));}return out.append('}').toString();}if(value instanceof JSONArray){JSONArray array=(JSONArray)value;StringBuilder out=new StringBuilder("[");for(int i=0;i<array.length();i++){if(i>0)out.append(',');out.append(canonical(array.get(i)));}return out.append(']').toString();}return value instanceof String?JSONObject.quote((String)value):String.valueOf(value);}
    private List<String> argv(String project,String cwd,boolean interactive,String command)throws Exception{
        File projectDir=files.project(project),work=files.resolve(project,cwd);if(!work.isDirectory())throw new IOException("Command working directory does not exist");
        if(!useIsolatedImage()){
            String shell=resolveHostShell();
            File toolchain=HostToolchain.resolveToolchainDir(context,projectDir);
            File envFile=HostToolchain.ensureEnvScript(context,projectDir,toolchain);
            List<String> args=new ArrayList<>();
            args.add(shell);
            if(!interactive){
                args.add("-c");
                args.add(". "+quoteShell(envFile.getAbsolutePath())+" && cd "+quoteShell(work.getAbsolutePath())+" && "+command);
            }
            return args;
        }
        String relative=projectDir.getCanonicalFile().toPath().relativize(work.toPath()).toString();String lib=context.getApplicationInfo().nativeLibraryDir;
        File executable=new File(lib,"libproot.so"),loader=new File(lib,"libproot_loader.so");if(!executable.canExecute()||!loader.canExecute())throw new IOException("APK 的原生启动器未正确解包，请重新安装完整 ARM64 版");
        List<String> args=new ArrayList<>(Arrays.asList(executable.getPath(),"-0","--link2symlink","--kill-on-exit","--sysvipc","-r",installer.root().getPath()));
        for(String mount:new String[]{"/dev","/proc","/sys","/system","/apex"})if(new File(mount).isDirectory()){args.add("-b");args.add(mount);}
        if(AccessSettings.sharedStorage(context)){File shared=android.os.Environment.getExternalStorageDirectory();if(shared.isDirectory()){File guestShared=new File(installer.root(),"shared");if(!guestShared.isDirectory()&&!guestShared.mkdirs())throw new IOException("无法创建 /shared 挂载目录");args.add("-b");args.add(shared.getAbsolutePath()+":/shared");}}
        File plugins=new File(context.getFilesDir(),"studio-plugins");if(!plugins.isDirectory())plugins.mkdirs();File guest=new File(installer.root(),"studio-plugins");if(!guest.isDirectory())guest.mkdirs();args.addAll(Arrays.asList("-b",plugins.getPath()+":/studio-plugins"));
        args.addAll(Arrays.asList("-b",projectDir.getPath()+":/workspace","-w","/workspace"+(relative.isEmpty()?"":"/"+relative),"/usr/bin/env","-i","HOME=/root","USER=root","LOGNAME=root","SHELL=/bin/bash","PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin","TERM=xterm-256color","LANG=C.UTF-8","COLORTERM=truecolor","TMPDIR=/tmp","/bin/bash"));
        if(interactive)args.add("--login");else{args.add("-lc");args.add(command);}return args;
    }
    private Map<String,String> environment(){
        return environment(null);
    }
    private Map<String,String> environment(File projectDir){
        return HostToolchain.buildEnvironment(context, projectDir);
    }
    private static final class Command{volatile int pid;volatile boolean cancelled;final CountDownLatch done=new CountDownLatch(1);volatile int exitCode;void cancel(){if(done.getCount()==0)return;cancelled=true;int target=pid;if(target>0){try{Os.kill(-target,OsConstants.SIGTERM);}catch(Exception ignored){}try{Os.kill(target,OsConstants.SIGTERM);}catch(Exception ignored){}Thread killer=new Thread(()->{try{if(!done.await(250,TimeUnit.MILLISECONDS)){try{Os.kill(-target,OsConstants.SIGKILL);}catch(Exception ignored){}try{Os.kill(target,OsConstants.SIGKILL);}catch(Exception ignored){}}}catch(InterruptedException ignored){}},"studio-kill");killer.setDaemon(true);killer.start();}}}
    private JSONObject command(String id,String project,String command,String cwd,int seconds)throws Exception{
        if(journal().cancelled(id))return new JSONObject().put("ok",false).put("executed",false).put("cancelled",true).put("error","命令在启动前已取消");
        if(command.isEmpty()||command.length()>32768||command.indexOf('\0')>=0)throw new IOException("Command must be 1–32768 characters without NUL");seconds=Math.max(1,Math.min(600,seconds));Command job=new Command();if(commands.putIfAbsent(id,job)!=null)throw new IOException("Command ID is already active");long start=SystemClock.elapsedRealtime();ScheduledFuture<?> progress=null;
        try{if(journal().cancelled(id)||job.cancelled)return new JSONObject().put("ok",false).put("executed",false).put("cancelled",true);File projectDir=files.project(project);List<String> args=argv(project,cwd,false,command);String[] env=environment(projectDir).entrySet().stream().map(e->e.getKey()+"="+e.getValue()).toArray(String[]::new);int[] spawned=NativePty.spawnPiped(args.get(0),projectDir.getPath(),args.toArray(new String[0]),env);job.pid=spawned[0];if(job.cancelled)job.cancel();
            ParcelFileDescriptor outFd=ParcelFileDescriptor.adoptFd(spawned[1]),errFd=ParcelFileDescriptor.adoptFd(spawned[2]);CommandCapture stdout=new CommandCapture(new ParcelFileDescriptor.AutoCloseInputStream(outFd)),stderr=new CommandCapture(new ParcelFileDescriptor.AutoCloseInputStream(errFd));Thread out=new Thread(stdout,"studio-stdout"),err=new Thread(stderr,"studio-stderr");out.start();err.start();
            final long[] revision={-1,-1,0};progress=processCleanup.scheduleAtFixedRate(()->{try{
                CommandCapture.Snapshot a=stdout.snapshot(),b=stderr.snapshot();if(a.revision==revision[0]&&b.revision==revision[1])return;
                revision[0]=a.revision;revision[1]=b.revision;event(new JSONObject().put("type","command-output").put("id",id).put("project",project).put("sequence",++revision[2]).put("stdout",a.text).put("stderr",b.text).put("durationMs",SystemClock.elapsedRealtime()-start).put("truncated",a.truncated||b.truncated));
            }catch(Exception ignored){/* A detached view cannot interrupt an executing command. */}},0,120,TimeUnit.MILLISECONDS);
            new Thread(()->{job.exitCode=JNI.waitFor(job.pid);job.done.countDown();},"studio-command-wait").start();
            boolean finished=job.done.await(seconds,TimeUnit.SECONDS);if(!finished)job.cancel();if(!job.done.await(600,TimeUnit.MILLISECONDS)){try{Os.kill(-job.pid,OsConstants.SIGKILL);}catch(Exception ignored){}try{Os.kill(job.pid,OsConstants.SIGKILL);}catch(Exception ignored){}job.done.await(400,TimeUnit.MILLISECONDS);}out.join(job.cancelled?250:3000);err.join(job.cancelled?250:3000);
            boolean incomplete=out.isAlive()||err.isAlive();if(incomplete){try{outFd.close();}catch(IOException ignored){}try{errFd.close();}catch(IOException ignored){}}
            return new JSONObject().put("ok",finished&&!job.cancelled&&job.exitCode==0).put("stdout",stdout.text()).put("stderr",stderr.text()).put("exitCode",job.exitCode).put("timedOut",!finished).put("cancelled",job.cancelled&&finished).put("durationMs",SystemClock.elapsedRealtime()-start).put("truncated",stdout.truncated()||stderr.truncated()||incomplete).put("outputIncomplete",incomplete);
        }finally{if(progress!=null)progress.cancel(false);commands.remove(id);if(job.pid>0&&job.done.getCount()>0)job.cancel();}
    }
    private Pty terminal(JSONObject a)throws Exception{Pty t=terminals.get(a.getString("id"));if(t==null)throw new IOException("Terminal session not found");return t;}
    private final class Pty{
        final String id,project;final int fd,pid;final ParcelFileDescriptor descriptor;final FileInputStream input;final FileOutputStream output;final ByteArrayOutputStream pending=new ByteArrayOutputStream();volatile boolean exited,attached;boolean pendingTruncated;int exitCode;
        Pty(String id,String project,int fd,int pid)throws IOException{this.id=id;this.project=project;this.fd=fd;this.pid=pid;descriptor=ParcelFileDescriptor.adoptFd(fd);input=new FileInputStream(descriptor.getFileDescriptor());output=new FileOutputStream(descriptor.getFileDescriptor());}
        synchronized void accept(byte[] data,int length)throws JSONException{if(attached)event(new JSONObject().put("type","terminal").put("id",id).put("data",Base64.encodeToString(data,0,length,Base64.NO_WRAP)));else{if(pending.size()+length>262144){pendingTruncated=true;byte[] old=pending.toByteArray();pending.reset();int keep=Math.max(0,131072-length);pending.write(old,Math.max(0,old.length-keep),Math.min(keep,old.length));}pending.write(data,0,length);}}
        synchronized void finish(int code){exitCode=code;exited=true;try{descriptor.close();}catch(IOException ignored){}}
        synchronized void close(){if(exited)return;exited=true;try{Os.kill(pid,OsConstants.SIGQUIT);}catch(Exception ignored){}try{descriptor.close();}catch(IOException ignored){}}
    }
    private synchronized JSONObject openTerminal(String project,int rows,int cols)throws Exception{
        if(terminals.size()>=4)throw new IOException("最多 4 个终端会话");ensure(project);File projectDir=files.project(project);List<String> args=argv(project,"",true,null);Map<String,String> env=environment(projectDir);String[] envArray=env.entrySet().stream().map(e->e.getKey()+"="+e.getValue()).toArray(String[]::new);int[] pid=new int[1];
        int fd=JNI.createSubprocess(args.get(0),files.project(project).getPath(),args.toArray(new String[0]),envArray,pid,Math.max(2,Math.min(300,rows)),Math.max(10,Math.min(500,cols)),0,0);if(fd<0||pid[0]<=0)throw new IOException("创建 PTY 失败");
        String id=UUID.randomUUID().toString();Pty t=new Pty(id,project,fd,pid[0]);terminals.put(id,t);
        Thread reader=new Thread(()->{try{byte[] b=new byte[8192];int n;while((n=t.input.read(b))!=-1)t.accept(b,n);}catch(Exception ignored){}},"studio-pty-reader");reader.start();
        new Thread(()->{int code=JNI.waitFor(t.pid);try{reader.join(1000);}catch(InterruptedException e){Thread.currentThread().interrupt();}t.finish(code);try{if(t.attached)event(new JSONObject().put("type","terminal").put("id",id).put("exitCode",code));}catch(JSONException ignored){}},"studio-pty-wait").start();
        return new JSONObject().put("id",id).put("pid",pid[0]);
    }
    private JSONObject selfTest(String project)throws Exception{
        String script=useIsolatedImage()
                ?"/opt/studio/selftest/run.sh"
                :"inkvoy_env && (node -v 2>&1 || true) && (npm -v 2>&1 || true) && (bash --version 2>&1 | head -n 1 || true)";
        JSONObject result=command("selftest-"+UUID.randomUUID(),project,script,"",600);installer.verified(result.optBoolean("ok"));return result;
    }
    public void importFile(Uri uri,String project){workers.submit(()->{JSONObject event=new JSONObject();try{String name="imported-file";try(Cursor c=context.getContentResolver().query(uri,new String[]{OpenableColumns.DISPLAY_NAME},null,null,null)){if(c!=null&&c.moveToFirst())name=c.getString(0);}name=name.replaceAll("[\\\\/\\x00-\\x1f]","_");if(name.isEmpty()||name.equals(".")||name.equals(".."))name="imported-file";File target=files.resolve(project,name);if(target.exists()){String base=name;for(int i=1;target.exists();i++){name="import-"+i+"-"+base;target=files.resolve(project,name);}}File temp=File.createTempFile(".studio-import-",".tmp",files.project(project));boolean saved=false;try{try(InputStream in=context.getContentResolver().openInputStream(uri);FileOutputStream out=new FileOutputStream(temp)){if(in==null)throw new IOException("无法读取所选文件");byte[] b=new byte[65536];long total=0;int n;while((n=in.read(b))!=-1){total+=n;if(total>536870912L)throw new IOException("导入文件超过 512 MiB");out.write(b,0,n);}out.getFD().sync();}if(!temp.renameTo(target))throw new IOException("文件导入提交失败");saved=true;}finally{if(!saved)temp.delete();}event.put("path",name).put("project",project);}catch(Exception e){try{event.put("error",e.getMessage());}catch(JSONException ignored){}}try{event.put("type","import");}catch(JSONException ignored){}event(event);});}
    public void exportFile(Uri uri,String project,String path){workers.submit(()->{try{File source=files.resolve(project,path);if(!source.isFile())throw new IOException("请先保存要导出的文件");try(InputStream in=new FileInputStream(source);OutputStream out=context.getContentResolver().openOutputStream(uri,"wt")){if(out==null)throw new IOException("无法写入目标");byte[] b=new byte[65536];int n;while((n=in.read(b))!=-1)out.write(b,0,n);}event(new JSONObject().put("type","import").put("path","导出完成"));}catch(Exception e){try{event(new JSONObject().put("type","import").put("error",e.getMessage()));}catch(JSONException ignored){}}});}
    public void cancelAll(){managed.close();for(Command c:commands.values())c.cancel();for(Pty t:terminals.values())t.close();terminals.clear();}
    public void detachTerminals(){for(Pty t:terminals.values())synchronized(t){t.attached=false;}}
    public void close(){closed=true;if(accounts!=null)accounts.close();if(extensions!=null)extensions.close();cancelAll();extensionControl.shutdownNow();processCleanup.shutdown();workers.shutdownNow();Thread cleanup=new Thread(()->{try{while(!workers.awaitTermination(30,TimeUnit.SECONDS)){}if(journal!=null)journal.close();}catch(InterruptedException e){Thread.currentThread().interrupt();}},"studio-close-journal");cleanup.setDaemon(true);cleanup.start();}

    private String findBinary(String name) {
        String[] dirs = {
            context.getFilesDir().getAbsolutePath() + "/bin",
            "/system/bin",
            "/system/xbin",
            "/vendor/bin",
            "/data/data/com.termux/files/usr/bin",
            "/data/data/com.termux/files/home/.local/bin"
        };
        for (String d : dirs) {
            File f = new File(d, name);
            if (f.isFile() && f.canExecute()) return f.getAbsolutePath();
        }
        String pathEnv = System.getenv("PATH");
        if (pathEnv != null) {
            for (String d : pathEnv.split(":")) {
                if (d.isEmpty()) continue;
                File f = new File(d, name);
                if (f.isFile() && f.canExecute()) return f.getAbsolutePath();
            }
        }
        return "";
    }

    private JSONObject shizukuStatus() throws JSONException {
        String rish = findBinary("rish");
        if (rish.isEmpty()) {
            File localRish = new File(context.getFilesDir(), "rish");
            if (localRish.isFile()) rish = localRish.getAbsolutePath();
        }
        return ShizukuBridge.status(context, rish);
    }

    private JSONObject shizukuExec(String cmd) throws Exception {
        if (cmd == null || cmd.trim().isEmpty() || cmd.length() > 8192) throw new IOException("Shizuku 命令无效");
        if (ShizukuBridge.isBinderAlive() && ShizukuBridge.checkSelfPermission()) {
            return ShizukuBridge.exec(cmd, 20000L);
        }
        String rish = findBinary("rish");
        if (rish.isEmpty()) {
            File localRish = new File(context.getFilesDir(), "rish");
            if (localRish.isFile()) rish = localRish.getAbsolutePath();
        }
        if (rish.isEmpty()) {
            if (ShizukuBridge.isBinderAlive()) {
                throw new IOException("Shizuku 服务已连接但未授权，请先在「设置 → 系统权限与数据 → Shizuku」点击「申请 Shizuku 授权」");
            }
            throw new IOException("未连接 Shizuku 服务：请先启动 Shizuku 并重启 Inkvoy 后点击「申请 Shizuku 授权」");
        }
        ProcessBuilder pb = new ProcessBuilder("/system/bin/sh", rish, "-c", cmd);
        pb.environment().put("RISH_APPLICATION_ID", context.getPackageName());
        Process proc = pb.start();
        StringBuilder out = new StringBuilder(), err = new StringBuilder();
        Thread t1 = new Thread(() -> {
            try (BufferedReader br = new BufferedReader(new InputStreamReader(proc.getInputStream(), StandardCharsets.UTF_8))) {
                char[] buf = new char[2048]; int n;
                while ((n = br.read(buf)) != -1 && out.length() < 65536) out.append(buf, 0, n);
            } catch (Exception ignored) {}
        });
        Thread t2 = new Thread(() -> {
            try (BufferedReader br = new BufferedReader(new InputStreamReader(proc.getErrorStream(), StandardCharsets.UTF_8))) {
                char[] buf = new char[2048]; int n;
                while ((n = br.read(buf)) != -1 && err.length() < 32768) err.append(buf, 0, n);
            } catch (Exception ignored) {}
        });
        t1.start(); t2.start();
        boolean finished = proc.waitFor(20, TimeUnit.SECONDS);
        if (!finished) { proc.destroyForcibly(); throw new IOException("Shizuku 命令执行超时"); }
        t1.join(1000); t2.join(1000);
        return new JSONObject().put("ok", proc.exitValue() == 0).put("exitCode", proc.exitValue()).put("stdout", out.toString()).put("stderr", err.toString()).put("via", "rish");
    }

    private String getInstalledVersion(String pkg) {
        try {
            android.content.pm.PackageInfo pi = context.getPackageManager().getPackageInfo(pkg, 0);
            return pi.versionName == null ? "已安装" : pi.versionName;
        } catch (Exception ignored) {
            return "";
        }
    }

    private JSONObject lsposedStatus() throws JSONException {
        android.content.pm.PackageManager pm = context.getPackageManager();
        String lsposedVer = getInstalledVersion("org.lsposed.manager");
        String lspatchVer = getInstalledVersion("org.lsposed.lspatch");
        String edxposedVer = getInstalledVersion("org.meowcat.edxposed.manager");
        String xposedVer = getInstalledVersion("de.robv.android.xposed.installer");

        boolean lsposedInstalled = !lsposedVer.isEmpty();
        boolean lspatchInstalled = !lspatchVer.isEmpty();
        boolean xposedInstalled = !edxposedVer.isEmpty() || !xposedVer.isEmpty();

        String rootManager = "";
        if (!getInstalledVersion("com.topjohnwu.magisk").isEmpty()) rootManager = "Magisk";
        else if (!getInstalledVersion("me.weishu.kernelsu").isEmpty()) rootManager = "KernelSU";
        else if (!getInstalledVersion("me.bmax.apatch").isEmpty()) rootManager = "APatch";

        boolean suExists = !findBinary("su").isEmpty()
                || new File("/system/bin/su").exists()
                || new File("/system/xbin/su").exists()
                || new File("/sbin/su").exists();
        boolean daemonHint = new File("/data/adb/lspd").exists()
                || new File("/data/adb/modules/zygisk_lsposed").exists()
                || new File("/data/adb/modules/riru_lsposed").exists()
                || new File("/system/framework/XposedBridge.jar").exists();

        java.util.List<JSONObject> mods = new java.util.ArrayList<>();
        try {
            java.util.List<android.content.pm.ApplicationInfo> apps = pm.getInstalledApplications(android.content.pm.PackageManager.GET_META_DATA);
            for (android.content.pm.ApplicationInfo ai : apps) {
                android.os.Bundle meta = ai.metaData;
                if (meta == null) continue;
                boolean isMod = meta.getBoolean("xposedmodule", false);
                if (!isMod) {
                    Object raw = meta.get("xposedmodule");
                    if (raw != null && "true".equalsIgnoreCase(String.valueOf(raw))) isMod = true;
                }
                if (!isMod) continue;
                CharSequence labelCs = ai.loadLabel(pm);
                String name = labelCs == null ? ai.packageName : labelCs.toString();
                String desc = "";
                Object dObj = meta.get("xposeddescription");
                if (dObj instanceof Integer) {
                    try { desc = pm.getResourcesForApplication(ai).getString((Integer) dObj); } catch (Exception ignored) {}
                } else if (dObj != null) {
                    desc = String.valueOf(dObj);
                }
                Object minVerObj = meta.get("xposedminversion");
                String minVer = minVerObj == null ? "" : String.valueOf(minVerObj);
                String ver = getInstalledVersion(ai.packageName);
                mods.add(new JSONObject()
                        .put("name", name)
                        .put("packageName", ai.packageName)
                        .put("version", ver)
                        .put("minVersion", minVer)
                        .put("description", desc));
            }
            java.util.Collections.sort(mods, (a, b) -> a.optString("name").compareToIgnoreCase(b.optString("name")));
        } catch (Throwable ignored) {}

        JSONArray modulesArr = new JSONArray();
        for (JSONObject m : mods) modulesArr.put(m);

        String mode = lsposedInstalled ? "lsposed" : (lspatchInstalled ? "lspatch" : (xposedInstalled ? "xposed" : "none"));
        boolean ready = lsposedInstalled || lspatchInstalled || daemonHint;
        String notice;
        if (lsposedInstalled) {
            notice = "已检测到 LSPosed Manager (" + lsposedVer + ")"
                    + (rootManager.isEmpty() ? "" : " · " + rootManager)
                    + "，已扫描到 " + mods.size() + " 个 Xposed/LSPosed 模块";
        } else if (lspatchInstalled) {
            notice = "已检测到免 Root 框架 LSPatch (" + lspatchVer + ")，已扫描到 " + mods.size() + " 个 Xposed 模块";
        } else if (daemonHint) {
            notice = "检测到系统存在 LSPosed/Xposed 运行痕迹，已扫描到 " + mods.size() + " 个模块；可通过拨号盘或寄生管理器打开 LSPosed";
        } else if (suExists || !rootManager.isEmpty()) {
            notice = "检测到 Root 环境" + (rootManager.isEmpty() ? "" : " (" + rootManager + ")") + "，但未安装 LSPosed Manager，可在 Zygisk 中刷入 LSPosed 模块";
        } else {
            notice = "当前设备未检测到 Root / LSPosed；免 Root 设备可使用官方 LSPatch（配合 Shizuku 授权）加载 Xposed 模块";
        }

        return new JSONObject()
                .put("lsposedInstalled", lsposedInstalled)
                .put("lsposedVersion", lsposedVer)
                .put("lspatchInstalled", lspatchInstalled)
                .put("lspatchVersion", lspatchVer)
                .put("xposedInstalled", xposedInstalled)
                .put("rootManager", rootManager)
                .put("rootAvailable", suExists || !rootManager.isEmpty())
                .put("daemonHint", daemonHint)
                .put("shizukuGranted", ShizukuBridge.isBinderAlive() && ShizukuBridge.checkSelfPermission())
                .put("mode", mode)
                .put("ready", ready)
                .put("moduleCount", mods.size())
                .put("modules", modulesArr)
                .put("notice", notice);
    }


    private JSONObject hubFetch(String rawUrl) throws Exception {
        String target = rawUrl == null ? "" : rawUrl.trim();
        if (!target.startsWith("http://") && !target.startsWith("https://")) {
            throw new IOException("仅支持 http/https 地址");
        }
        java.net.HttpURLConnection conn = (java.net.HttpURLConnection) new java.net.URL(target).openConnection();
        conn.setInstanceFollowRedirects(true);
        conn.setConnectTimeout(7000);
        conn.setReadTimeout(7000);
        conn.setRequestMethod("GET");
        conn.setRequestProperty("Accept", "application/json, text/plain, */*");
        conn.setRequestProperty("Cache-Control", "no-cache");
        conn.setRequestProperty("User-Agent", "Inkvoy-Android/1.2.1");
        int code = conn.getResponseCode();
        InputStream stream = (code >= 200 && code < 400) ? conn.getInputStream() : conn.getErrorStream();
        StringBuilder sb = new StringBuilder();
        if (stream != null) {
            try (java.io.BufferedReader br = new java.io.BufferedReader(new java.io.InputStreamReader(stream, java.nio.charset.StandardCharsets.UTF_8))) {
                char[] buf = new char[4096];
                int n;
                while ((n = br.read(buf)) > 0 && sb.length() < 524288) {
                    sb.append(buf, 0, n);
                }
            }
        }
        conn.disconnect();
        JSONObject res = new JSONObject();
        res.put("ok", code >= 200 && code < 300);
        res.put("status", code);
        res.put("body", sb.toString());
        return res;
    }

    private JSONObject zipList(File zipFile)throws Exception{
        if(!zipFile.isFile())throw new IOException("压缩包不存在");
        JSONArray entries=new JSONArray();
        long totalBytes=0L;
        int count=0;
        try(java.util.zip.ZipInputStream zin=new java.util.zip.ZipInputStream(new FileInputStream(zipFile))){
            java.util.zip.ZipEntry ze;
            while((ze=zin.getNextEntry())!=null){
                count++;
                if(count<=300){
                    long sz=Math.max(0L,ze.getSize());
                    totalBytes+=sz;
                    entries.put(new JSONObject()
                        .put("name",ze.getName())
                        .put("directory",ze.isDirectory())
                        .put("bytes",sz));
                }
                zin.closeEntry();
            }
        }
        return new JSONObject().put("ok",true).put("count",count).put("totalBytes",totalBytes).put("entries",entries);
    }
    private JSONObject unzipFile(String project,String relPath,String destRel)throws Exception{
        File zipFile=files.resolve(project,relPath);
        if(!zipFile.isFile())throw new IOException("压缩包不存在");
        String targetRel=destRel==null?"":destRel.trim();
        if(targetRel.isEmpty()){
            String base=relPath.replaceAll("(?i)\\.zip$","");
            targetRel=base.equals(relPath)?(relPath+"_unzipped"):base;
        }
        File destDir=files.resolve(project,targetRel);
        if(!destDir.isDirectory()&&!destDir.mkdirs())throw new IOException("无法创建解压目标目录");
        String canonDest=destDir.getCanonicalPath()+File.separator;
        int extracted=0;
        long totalWritten=0L;
        byte[] buf=new byte[8192];
        try(java.util.zip.ZipInputStream zin=new java.util.zip.ZipInputStream(new FileInputStream(zipFile))){
            java.util.zip.ZipEntry ze;
            while((ze=zin.getNextEntry())!=null){
                if(++extracted>600)throw new IOException("压缩包内文件数超过 600 上限");
                File out=new File(destDir,ze.getName());
                String canonOut=out.getCanonicalPath();
                if(!canonOut.startsWith(canonDest)&&!canonOut.equals(destDir.getCanonicalPath())){
                    throw new IOException("检测到非法路径穿越条目："+ze.getName());
                }
                if(ze.isDirectory()){
                    out.mkdirs();
                }else{
                    File parent=out.getParentFile();
                    if(parent!=null&&!parent.isDirectory())parent.mkdirs();
                    try(FileOutputStream fos=new FileOutputStream(out)){
                        int n;
                        while((n=zin.read(buf))!=-1){
                            totalWritten+=n;
                            if(totalWritten>64L*1024L*1024L)throw new IOException("解压总大小超过 64 MB 限制");
                            fos.write(buf,0,n);
                        }
                    }
                }
                zin.closeEntry();
            }
        }
        return new JSONObject().put("ok",true).put("dest",targetRel).put("extracted",extracted).put("bytes",totalWritten);
    }

}
