package io.github.deepseekbridge;

import android.accessibilityservice.*;
import android.content.*;
import android.content.pm.*;
import android.graphics.*;
import android.os.*;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.view.*;
import android.view.accessibility.*;
import android.widget.Button;
import org.json.*;
import java.io.*;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;

/** Explicitly armed, foreground-app control. UI trees are read only on request. */
public class AppControlService extends AccessibilityService {
    interface Result{void done(JSONObject value);}
    private static volatile AppControlService instance;
    private static final ExecutorService captures=Executors.newSingleThreadExecutor(r->{Thread t=new Thread(r,"app-capture-encoder");t.setDaemon(true);return t;});
    private final Handler main=new Handler(Looper.getMainLooper());
    private final Map<String,Target> references=new HashMap<>();
    private final Map<Integer,SomMark> somMarks=new HashMap<>();
    private final Set<String> cancelled=Collections.synchronizedSet(new LinkedHashSet<>());
    private static final java.util.regex.Pattern SENSITIVE_PATTERN=java.util.regex.Pattern.compile("(立即支付|确认支付|确认付款|去支付|付款|转账|汇款|确认转账|永久删除|彻底删除|删除账号|注销账号|卸载应用|卸载|清空数据|confirm\\s*pay|pay\\s*now|transfer|delete\\s*account|uninstall)",java.util.regex.Pattern.CASE_INSENSITIVE);
    private static final class SomMark{int id,cx,cy,left,top,right,bottom;String ref,label;boolean clickable,editable;}
    private volatile boolean armed;
    private volatile int generation;
    private volatile String operationId="";
    private String observation="",observedPackage="";
    private int observedWindow,observedWidth,observedHeight,scrollEpoch,observedEpoch;
    private long observedAt;
    private View stop;
    private android.widget.TextView overlayStatus;
    private static final class Target{String path,pkg,viewId,cls,text,description;boolean editable;int window;}
    @Override protected void onServiceConnected(){instance=this;armed=false;generation++;}
    @Override public void onAccessibilityEvent(AccessibilityEvent e){int t=e.getEventType();if(t==AccessibilityEvent.TYPE_VIEW_SCROLLED||t==AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED||t==AccessibilityEvent.TYPE_WINDOWS_CHANGED)scrollEpoch++;}
    @Override public void onInterrupt(){pause();}
    @Override public void onDestroy(){pause();if(instance==this)instance=null;super.onDestroy();}
    static boolean protectedPackage(Context c,String pkg){return pkg==null||pkg.isEmpty()||pkg.equals(c.getPackageName())||pkg.equals("android")||pkg.equals("com.android.systemui")||pkg.equals("com.android.settings")||pkg.contains("permissioncontroller")||pkg.contains("packageinstaller");}
    static Set<String> allowed(Context c){return new HashSet<>(c.getSharedPreferences("studio-app-control",MODE_PRIVATE).getStringSet("allowed",Collections.emptySet()));}
    static JSONObject status(Context c)throws JSONException{
        boolean enabled=false;String saved=Settings.Secure.getString(c.getContentResolver(),Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);ComponentName component=new ComponentName(c,AppControlService.class);
        if(saved!=null)for(String entry:saved.split(":")){ComponentName value=ComponentName.unflattenFromString(entry);if(component.equals(value))enabled=true;}
        AppControlService s=instance;JSONArray apps=new JSONArray();for(String pkg:allowed(c))apps.put(pkg);
        return new JSONObject().put("enabled",enabled||s!=null).put("connected",s!=null).put("armed",s!=null&&s.armed).put("allowedPackages",apps).put("screenshotSupported",Build.VERSION.SDK_INT>=30).put("notice",s==null?"在系统无障碍设置中启用 Inkvoy App 操控":s.armed?"允许操作所选 App；悬浮按钮可随时暂停":"已连接，操作已暂停");
    }
    static JSONObject applications(Context c)throws Exception{
        JSONArray result=new JSONArray();Set<String> seen=new HashSet<>();PackageManager pm=c.getPackageManager();List<ResolveInfo> rows=pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER),0);rows.sort(Comparator.comparing(r->String.valueOf(r.loadLabel(pm)),String.CASE_INSENSITIVE_ORDER));
        for(ResolveInfo row:rows){String pkg=row.activityInfo.packageName;if(protectedPackage(c,pkg)||!seen.add(pkg))continue;result.put(new JSONObject().put("package",pkg).put("label",String.valueOf(row.loadLabel(pm))));if(result.length()>=250)break;}
        return new JSONObject().put("apps",result).put("status",status(c));
    }
    static JSONObject configure(Context c,JSONArray packages)throws Exception{
        if(packages.length()>30)throw new IOException("最多选择 30 个允许操控的 App");Set<String> selected=new HashSet<>();for(int i=0;i<packages.length();i++){String pkg=packages.getString(i);if(protectedPackage(c,pkg)||!pkg.matches("[a-zA-Z0-9_]+(?:\\.[a-zA-Z0-9_]+)+")||c.getPackageManager().getLaunchIntentForPackage(pkg)==null)throw new IOException("App 不可启动或属于系统授权界面："+pkg);selected.add(pkg);}
        AppControlService s=instance;if(s!=null)return s.await(()->{s.pause();saveSelection(c,selected);return status(c);});saveSelection(c,selected);return status(c);
    }
    private static void saveSelection(Context c,Set<String> selected)throws IOException{if(!c.getSharedPreferences("studio-app-control",MODE_PRIVATE).edit().putStringSet("allowed",selected).commit())throw new IOException("App 选择未能保存");}
    static JSONObject setArmed(Context c,boolean enabled)throws Exception{
        AppControlService s=instance;if(s==null){if(enabled)throw new IOException("请先在系统设置中启用 Inkvoy 无障碍服务");return status(c);}
        return s.await(()->{if(enabled){if(allowed(c).isEmpty())throw new IOException("先选择允许操控的 App");s.armed=true;s.generation++;try{s.showStop();}catch(Exception e){s.pause();throw new IOException("无法显示暂停按钮，操控未启用");}}else s.pause();return status(c);});
    }
    static void cancel(String id){AppControlService s=instance;if(s!=null){s.cancelled.add(id);synchronized(s.cancelled){while(s.cancelled.size()>256)s.cancelled.remove(s.cancelled.iterator().next());}if(id.equals(s.operationId))s.main.post(s::pause);}}
    private interface MainCall{JSONObject run()throws Exception;}
    private JSONObject await(MainCall action)throws Exception{
        if(Looper.myLooper()==Looper.getMainLooper())return action.run();CompletableFuture<JSONObject> future=new CompletableFuture<>();main.post(()->{if(future.isDone())return;try{future.complete(action.run());}catch(Exception e){future.completeExceptionally(e);}});try{return future.get(5,TimeUnit.SECONDS);}catch(TimeoutException e){future.cancel(false);throw new IOException("操控请求超时；未自动重试");}catch(ExecutionException e){throw new IOException(e.getCause().getMessage());}
    }
    static JSONObject tool(Context context,String id,JSONObject a)throws Exception{
        if(a.optString("action").equals("status"))return status(context);AppControlService s=instance;if(s==null)throw new IOException("无障碍服务尚未启用，请由用户开启");
        CompletableFuture<JSONObject> future=new CompletableFuture<>();s.main.post(()->{if(future.isDone())return;try{s.perform(id,a,value->{if(!future.complete(value)){String capture=value.optString("captureFile");if(!capture.isEmpty())new File(capture).delete();}});}catch(Exception e){future.completeExceptionally(e);}});
        try{return future.get(8,TimeUnit.SECONDS);}catch(TimeoutException e){future.cancel(false);cancel(id);throw new IOException("App 操控结果未确认；请重新观察，不要重复操作");}catch(ExecutionException e){throw new IOException(e.getCause().getMessage());}
    }
    void pause(){armed=false;generation++;operationId="";observation="";references.clear();somMarks.clear();if(stop!=null){try{((WindowManager)getSystemService(WINDOW_SERVICE)).removeView(stop);}catch(Exception ignored){}stop=null;overlayStatus=null;}}
    private void setOverlayText(String statusText){
        if(overlayStatus!=null){main.post(()->{if(overlayStatus!=null)overlayStatus.setText(statusText);});}
    }
    private void showStop(){
        if(stop!=null)return;
        final WindowManager wm=(WindowManager)getSystemService(WINDOW_SERVICE);
        android.widget.LinearLayout bar=new android.widget.LinearLayout(this);
        bar.setOrientation(android.widget.LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        android.graphics.drawable.GradientDrawable bg=new android.graphics.drawable.GradientDrawable();
        bg.setColor(0xF8FFFFFF);bg.setCornerRadius(56f);
        bar.setBackground(bg);bar.setElevation(14f);bar.setPadding(20,10,16,10);

        android.widget.TextView statusTv=new android.widget.TextView(this);
        statusTv.setText("Inkvoy 就绪");
        statusTv.setTextSize(11.5f);
        statusTv.setTextColor(0xFF111827);
        statusTv.setTypeface(Typeface.DEFAULT_BOLD);
        statusTv.setPadding(6,0,14,0);
        overlayStatus=statusTv;

        Button askBtn=new Button(this);askBtn.setText("看屏指令");askBtn.setTextSize(11f);askBtn.setTextColor(0xFF2563EB);askBtn.setBackgroundColor(Color.TRANSPARENT);askBtn.setPadding(10,4,10,4);askBtn.setMinHeight(0);askBtn.setMinimumHeight(0);askBtn.setMinWidth(0);askBtn.setMinimumWidth(0);
        askBtn.setOnClickListener(v->{try{Intent i=getPackageManager().getLaunchIntentForPackage(getPackageName());if(i!=null){i.putExtra("inkvoy_assist_screen",true);i.putExtra("inkvoy_assist_pkg",observedPackage);startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_REORDER_TO_FRONT));}}catch(Exception ignored){}});

        Button retBtn=new Button(this);retBtn.setText("返回");retBtn.setTextSize(11f);retBtn.setTextColor(0xFF374151);retBtn.setBackgroundColor(Color.TRANSPARENT);retBtn.setPadding(10,4,10,4);retBtn.setMinHeight(0);retBtn.setMinimumHeight(0);retBtn.setMinWidth(0);retBtn.setMinimumWidth(0);
        retBtn.setOnClickListener(v->{try{Intent i=getPackageManager().getLaunchIntentForPackage(getPackageName());if(i!=null)startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_REORDER_TO_FRONT));}catch(Exception ignored){}});

        Button pauseBtn=new Button(this);pauseBtn.setText("急停");pauseBtn.setTextSize(11f);pauseBtn.setTextColor(0xFFDC2626);pauseBtn.setBackgroundColor(Color.TRANSPARENT);pauseBtn.setPadding(10,4,10,4);pauseBtn.setMinHeight(0);pauseBtn.setMinimumHeight(0);pauseBtn.setMinWidth(0);pauseBtn.setMinimumWidth(0);
        pauseBtn.setContentDescription("暂停 Inkvoy 的 App 操控");pauseBtn.setOnClickListener(v->pause());

        bar.addView(statusTv);bar.addView(askBtn);bar.addView(retBtn);bar.addView(pauseBtn);stop=bar;
        final WindowManager.LayoutParams p=new WindowManager.LayoutParams(WindowManager.LayoutParams.WRAP_CONTENT,WindowManager.LayoutParams.WRAP_CONTENT,WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE|WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,PixelFormat.TRANSLUCENT);
        p.gravity=Gravity.TOP|Gravity.START;p.x=24;p.y=96;
        final float[] drag=new float[4];
        statusTv.setOnTouchListener((v,ev)->{
            switch(ev.getAction()){
                case MotionEvent.ACTION_DOWN:drag[0]=p.x;drag[1]=p.y;drag[2]=ev.getRawX();drag[3]=ev.getRawY();return true;
                case MotionEvent.ACTION_MOVE:p.x=(int)(drag[0]+(ev.getRawX()-drag[2]));p.y=(int)(drag[1]+(ev.getRawY()-drag[3]));try{wm.updateViewLayout(stop,p);}catch(Exception ignored){}return true;
                default:return false;
            }
        });
        wm.addView(stop,p);
    }
    private void guard()throws IOException{if(!armed)throw new IOException("App 操控已暂停，请用户在 Inkvoy 中恢复");}
    private AccessibilityNodeInfo foreground()throws IOException{
        guard();
        AccessibilityNodeInfo root=getRootInActiveWindow();
        if(root==null){
            List<AccessibilityWindowInfo> wins=getWindows();
            if(wins!=null)for(AccessibilityWindowInfo w:wins){if(w.getType()==AccessibilityWindowInfo.TYPE_APPLICATION){AccessibilityNodeInfo r=w.getRoot();if(r!=null){root=r;break;}}}
        }
        if(root==null)throw new IOException("当前 App 没有提供可访问窗口，请先解锁并打开允许的 App");
        String pkg=String.valueOf(root.getPackageName());
        if(protectedPackage(this,pkg)||!allowed(this).contains(pkg)){root.recycle();throw new IOException("当前界面未获操控许可；可 launch 打开用户所选 App，系统授权界面请用户操作");}
        return root;
    }
    private DisplayMetrics screen(){DisplayMetrics d=new DisplayMetrics();((WindowManager)getSystemService(WINDOW_SERVICE)).getDefaultDisplay().getRealMetrics(d);return d;}
    private static String text(CharSequence value){return value==null?"":value.toString().substring(0,Math.min(value.length(),500));}
    private JSONObject observe()throws Exception{
        AccessibilityNodeInfo root=foreground();try{references.clear();JSONArray nodes=new JSONArray();int[] visited={0};collect(root,"0",nodes,visited);DisplayMetrics d=screen();observedPackage=String.valueOf(root.getPackageName());observedWindow=root.getWindowId();observedWidth=d.widthPixels;observedHeight=d.heightPixels;observedEpoch=scrollEpoch;observedAt=SystemClock.uptimeMillis();observation=UUID.randomUUID().toString();return new JSONObject().put("ok",true).put("package",observedPackage).put("window",observedWindow).put("observation",observation).put("viewport",new JSONObject().put("width",d.widthPixels).put("height",d.heightPixels).put("coordinateSpace","physical screen pixels")).put("nodes",nodes).put("truncated",visited[0]>=1200||nodes.length()>=200);}
        finally{root.recycle();}
    }
    private void collect(AccessibilityNodeInfo n,String path,JSONArray nodes,int[] visited)throws Exception{
        if(++visited[0]>1200||nodes.length()>=200)return;
        if(n.isVisibleToUser()&&(n.isClickable()||n.isEditable()||n.isScrollable()||n.getText()!=null||n.getContentDescription()!=null)){
            Rect r=new Rect();n.getBoundsInScreen(r);Target target=new Target();target.path=path;target.pkg=String.valueOf(n.getPackageName());target.window=n.getWindowId();target.viewId=text(n.getViewIdResourceName());target.cls=text(n.getClassName());target.editable=n.isEditable();target.description=text(n.getContentDescription());target.text=n.isPassword()?"":text(n.getText());String ref="node-"+RuntimeInstaller.hex(MessageDigest.getInstance("SHA-256").digest((target.pkg+target.window+path+target.viewId+target.cls+(target.editable?"":target.text+target.description)).getBytes(java.nio.charset.StandardCharsets.UTF_8))).substring(0,16);references.put(ref,target);
            nodes.put(new JSONObject().put("ref",ref).put("text",n.isPassword()?"[密码已隐藏]":target.text).put("label",n.isPassword()?"密码输入框":text(n.getContentDescription())).put("resourceId",target.viewId).put("class",target.cls).put("clickable",n.isClickable()).put("editable",n.isEditable()).put("scrollable",n.isScrollable()).put("enabled",n.isEnabled()).put("checked",n.isChecked()).put("bounds",new JSONArray(new int[]{r.left,r.top,r.right,r.bottom})));
        }
        for(int i=0;i<n.getChildCount()&&visited[0]<1200&&nodes.length()<200;i++){AccessibilityNodeInfo child=n.getChild(i);if(child!=null)try{collect(child,path+"."+i,nodes,visited);}finally{child.recycle();}}
    }
    private AccessibilityNodeInfo target(AccessibilityNodeInfo root,JSONObject a)throws Exception{
        String ref=a.optString("ref");if(!ref.isEmpty()){
            Target t=references.get(ref);if(t==null||!t.pkg.equals(String.valueOf(root.getPackageName()))||t.window!=root.getWindowId())throw new IOException("目标已过期，请 observe 后使用新 ref");AccessibilityNodeInfo node=AccessibilityNodeInfo.obtain(root);String[] parts=t.path.split("\\.");for(int i=1;i<parts.length;i++){AccessibilityNodeInfo child=node.getChild(Integer.parseInt(parts[i]));node.recycle();if(child==null)throw new IOException("目标已离开界面，请重新观察");node=child;}
            if(!t.viewId.equals(text(node.getViewIdResourceName()))||!t.cls.equals(text(node.getClassName()))||!t.editable&&(!t.text.equals(text(node.getText()))||!t.description.equals(text(node.getContentDescription())))){node.recycle();throw new IOException("目标内容已改变，请重新观察");}return node;
        }
        String label=a.optString("target"),resource=a.optString("resource_id");if(label.isEmpty()&&resource.isEmpty())throw new IOException("请提供观察到的 ref 或唯一的目标标签");List<AccessibilityNodeInfo> found=new ArrayList<>();find(root,label,resource,found,new int[]{0});if(found.size()!=1){for(AccessibilityNodeInfo n:found)n.recycle();throw new IOException(found.isEmpty()?"没有找到该目标，请重新观察":"目标标签不唯一，请使用 ref");}return found.get(0);
    }
    private void find(AccessibilityNodeInfo n,String label,String resource,List<AccessibilityNodeInfo> found,int[] count){if(++count[0]>1200||found.size()>1)return;if(n.isVisibleToUser()&&(resource.isEmpty()||resource.equals(n.getViewIdResourceName()))&&(label.isEmpty()||label.equals(text(n.getText()))||label.equals(text(n.getContentDescription()))))found.add(AccessibilityNodeInfo.obtain(n));for(int i=0;i<n.getChildCount()&&count[0]<1200&&found.size()<2;i++){AccessibilityNodeInfo child=n.getChild(i);if(child!=null)try{find(child,label,resource,found,count);}finally{child.recycle();}}}
    private static String matchSensitive(String... texts){
        for(String t:texts){
            if(t==null||t.isEmpty())continue;
            java.util.regex.Matcher m=SENSITIVE_PATTERN.matcher(t);
            if(m.find())return m.group(1);
        }
        return "";
    }
    private List<SomMark> buildSomMarks(JSONObject snapshot)throws Exception{
        somMarks.clear();
        List<SomMark> list=new ArrayList<>();
        JSONArray nodes=snapshot.optJSONArray("nodes");
        int w=Math.max(1,observedWidth),h=Math.max(1,observedHeight);
        if(nodes!=null){
            for(int i=0;i<nodes.length()&&list.size()<48;i++){
                JSONObject n=nodes.optJSONObject(i);if(n==null)continue;
                if(!n.optBoolean("enabled",true))continue;
                boolean interactive=n.optBoolean("clickable")||n.optBoolean("editable")||n.optBoolean("scrollable");
                if(!interactive)continue;
                JSONArray b=n.optJSONArray("bounds");if(b==null||b.length()<4)continue;
                int l=Math.max(0,b.optInt(0)),t=Math.max(0,b.optInt(1)),r=Math.min(w,b.optInt(2)),bt=Math.min(h,b.optInt(3));
                if(r-l<16||bt-t<16)continue;
                int cx=(l+r)/2,cy=(t+bt)/2;
                boolean dup=false;
                for(SomMark prev:list){if(Math.abs(prev.cx-cx)<24&&Math.abs(prev.cy-cy)<24){dup=true;break;}}
                if(dup)continue;
                SomMark m=new SomMark();
                m.id=list.size()+1;m.left=l;m.top=t;m.right=r;m.bottom=bt;m.cx=cx;m.cy=cy;
                m.ref=n.optString("ref");m.clickable=n.optBoolean("clickable");m.editable=n.optBoolean("editable");
                String lbl=n.optString("text");if(lbl.isEmpty())lbl=n.optString("label");if(lbl.isEmpty())lbl=n.optString("resourceId");
                m.label=lbl.length()>48?lbl.substring(0,48):lbl;
                list.add(m);somMarks.put(m.id,m);
            }
        }
        boolean isGrid=list.size()<4;
        if(isGrid){
            somMarks.clear();list.clear();
            int cols=4,rows=6;
            int topPad=(int)(h*0.07f),botPad=(int)(h*0.07f),usableH=Math.max(1,h-topPad-botPad);
            for(int r=0;r<rows;r++){
                for(int c=0;c<cols;c++){
                    SomMark m=new SomMark();
                    m.id=list.size()+1;
                    m.left=c*w/cols;m.right=(c+1)*w/cols;
                    m.top=topPad+r*usableH/rows;m.bottom=topPad+(r+1)*usableH/rows;
                    m.cx=(m.left+m.right)/2;m.cy=(m.top+m.bottom)/2;
                    m.ref="";m.label="grid("+c+","+r+")";m.clickable=true;m.editable=false;
                    list.add(m);somMarks.put(m.id,m);
                }
            }
        }
        JSONArray marksJson=new JSONArray();
        for(SomMark m:list){
            marksJson.put(new JSONObject().put("id",m.id).put("label",m.label).put("cx",m.cx).put("cy",m.cy).put("clickable",m.clickable).put("editable",m.editable).put("ref",m.ref));
        }
        snapshot.put("somMode",isGrid?"grid":"nodes").put("marks",marksJson);
        return list;
    }
    private static void drawSomOverlay(Bitmap bmp,List<SomMark> marks,boolean isGrid){
        if(bmp==null||marks==null||marks.isEmpty())return;
        Canvas canvas=new Canvas(bmp);
        float scale=Math.max(1f,bmp.getWidth()/1080f);
        Paint boxPaint=new Paint(Paint.ANTI_ALIAS_FLAG);
        boxPaint.setStyle(Paint.Style.STROKE);
        boxPaint.setStrokeWidth(2.4f*scale);
        boxPaint.setColor(isGrid?0x662563EB:0xCC2563EB);
        Paint badgeBg=new Paint(Paint.ANTI_ALIAS_FLAG);
        badgeBg.setStyle(Paint.Style.FILL);
        badgeBg.setColor(0xE6111827);
        Paint badgeText=new Paint(Paint.ANTI_ALIAS_FLAG);
        badgeText.setColor(Color.WHITE);
        badgeText.setTypeface(Typeface.DEFAULT_BOLD);
        badgeText.setTextSize(26f*scale);
        badgeText.setTextAlign(Paint.Align.CENTER);
        Paint.FontMetrics fm=badgeText.getFontMetrics();
        float textOffset=(fm.descent-fm.ascent)/2f-fm.descent;
        float padX=10f*scale,badgeH=34f*scale,radius=10f*scale;
        for(SomMark m:marks){
            if(isGrid){
                canvas.drawLine(m.cx-14f*scale,m.cy,m.cx+14f*scale,m.cy,boxPaint);
                canvas.drawLine(m.cx,m.cy-14f*scale,m.cx,m.cy+14f*scale,boxPaint);
            }else{
                canvas.drawRoundRect(new RectF(m.left,m.top,m.right,m.bottom),8f*scale,8f*scale,boxPaint);
            }
            String num=String.valueOf(m.id);
            float tw=badgeText.measureText(num);
            float bw=Math.max(badgeH,tw+padX*2f);
            float bx=isGrid?(m.cx-bw/2f):Math.max(2f,Math.min(bmp.getWidth()-bw-2f,m.left));
            float by=isGrid?(m.cy-badgeH/2f):Math.max(2f,Math.min(bmp.getHeight()-badgeH-2f,m.top));
            canvas.drawRoundRect(new RectF(bx,by,bx+bw,by+badgeH),radius,radius,badgeBg);
            canvas.drawText(num,bx+bw/2f,by+badgeH/2f+textOffset,badgeText);
        }
    }
    void perform(String id,JSONObject a,Result reply)throws Exception{
        guard();if(cancelled.contains(id))throw new IOException("此 App 操作已取消，未执行");if(!operationId.isEmpty())throw new IOException("另一个 App 操作尚未结束");final int ticket=generation;final String action=a.getString("action");operationId=id;
        setOverlayText("执行: "+action);
        Result finish=value->{if(operationId.equals(id))operationId="";setOverlayText("Inkvoy 就绪");reply.done(value);};
        try{
            if(action.equals("launch")){String pkg=a.getString("package");if(protectedPackage(this,pkg)||!allowed(this).contains(pkg))throw new IOException("此 App 不在用户选择范围内");Intent intent=getPackageManager().getLaunchIntentForPackage(pkg);if(intent==null)throw new IOException("App 不可启动");startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));after(ticket,action,true,finish,350);return;}
            if(action.equals("observe")){finish.done(observe());return;}
            AccessibilityNodeInfo root=foreground();try{
                if(action.equals("screenshot")||action.equals("som_screenshot")){
                    if(Build.VERSION.SDK_INT<30)throw new IOException("Android 11 以下可使用界面元素观察，系统截图需 Android 11+");
                    boolean withSom=action.equals("som_screenshot")||a.optBoolean("som",false);
                    JSONObject snap=observe();
                    List<SomMark> marks=withSom?buildSomMarks(snap):Collections.emptyList();
                    boolean isGrid=withSom&&"grid".equals(snap.optString("somMode"));
                    screenshot(ticket,snap,scrollEpoch,withSom,marks,isGrid,finish);return;
                }
                int markId=a.optInt("mark",0);
                if(markId>0&&(action.equals("click")||action.equals("long_click")||action.equals("type"))){
                    SomMark m=somMarks.get(markId);
                    if(m==null)throw new IOException("编号 ["+markId+"] 不存在或已过期，请先调用 som_screenshot 获取最新编号");
                    DisplayMetrics d=screen();
                    if(!String.valueOf(root.getPackageName()).equals(observedPackage)||root.getWindowId()!=observedWindow||d.widthPixels!=observedWidth||d.heightPixels!=observedHeight||observedEpoch!=scrollEpoch||SystemClock.uptimeMillis()-observedAt>30000)throw new IOException("SoM 视觉编号已过期，请重新执行 som_screenshot");
                    if(!a.optBoolean("confirm_sensitive",false)&&(action.equals("click")||action.equals("long_click"))){
                        String hit=matchSensitive(m.label);
                        if(!hit.isEmpty()){finish.done(new JSONObject().put("ok",false).put("requiresConfirmation",true).put("sensitiveMatch",hit).put("mark",markId).put("error","检测到高风险敏感操作（「"+hit+"」），请先调用 ask_user 向用户确认后再传入 confirm_sensitive=true 执行"));return;}
                    }
                    if(action.equals("type")&&!m.ref.isEmpty()){
                        a.put("ref",m.ref);
                    }else{
                        Path path=new Path();path.moveTo(m.cx,m.cy);
                        long dur=action.equals("long_click")?600:60;
                        boolean accepted=dispatchGesture(new GestureDescription.Builder().addStroke(new GestureDescription.StrokeDescription(path,0,dur)).build(),new GestureResultCallback(){@Override public void onCompleted(GestureDescription g){after(ticket,action,true,finish,180);}@Override public void onCancelled(GestureDescription g){finish.done(failure("手势被中断；请观察结果，不要自动重试"));}},main);
                        if(!accepted)finish.done(failure("系统未接受手势"));
                        return;
                    }
                }
                if(action.equals("back")||action.equals("home")||action.equals("recents")){int global=action.equals("back")?GLOBAL_ACTION_BACK:action.equals("home")?GLOBAL_ACTION_HOME:GLOBAL_ACTION_RECENTS;after(ticket,action,performGlobalAction(global),finish,220);return;}
                if(action.equals("swipe")||a.has("x")&&action.equals("click")){
                    DisplayMetrics d=screen();if(!a.optString("observation").equals(observation)||!String.valueOf(root.getPackageName()).equals(observedPackage)||root.getWindowId()!=observedWindow||d.widthPixels!=observedWidth||d.heightPixels!=observedHeight||observedEpoch!=scrollEpoch||SystemClock.uptimeMillis()-observedAt>30000)throw new IOException("坐标观察已过期，请重新 observe 或 screenshot");
                    float x=(float)a.getDouble("x"),y=(float)a.getDouble("y"),endX=action.equals("swipe")?(float)a.getDouble("end_x"):x,endY=action.equals("swipe")?(float)a.getDouble("end_y"):y;for(float v:new float[]{x,y,endX,endY})if(Float.isNaN(v)||Float.isInfinite(v))throw new IOException("坐标无效");if(x<0||endX<0||y<0||endY<0||x>=d.widthPixels||endX>=d.widthPixels||y>=d.heightPixels||endY>=d.heightPixels)throw new IOException("坐标超出屏幕");Path path=new Path();path.moveTo(x,y);if(action.equals("swipe"))path.lineTo(endX,endY);long duration=action.equals("swipe")?Math.max(100,Math.min(700,a.optInt("duration_ms",350))):60;
                    boolean accepted=dispatchGesture(new GestureDescription.Builder().addStroke(new GestureDescription.StrokeDescription(path,0,duration)).build(),new GestureResultCallback(){@Override public void onCompleted(GestureDescription g){after(ticket,action,true,finish,180);}@Override public void onCancelled(GestureDescription g){finish.done(failure("手势被中断；请观察结果，不要自动重试"));}},main);if(!accepted)finish.done(failure("系统未接受手势"));return;
                }
                AccessibilityNodeInfo n=target(root,a);try{if(!n.isVisibleToUser()||!n.isEnabled())throw new IOException("目标当前不可操作");boolean ok;
                    if(action.equals("type")||action.equals("clear")){if(!n.isEditable())throw new IOException("目标不是可编辑输入框");String value=action.equals("clear")?"":a.getString("text");if(value.length()>16000)throw new IOException("输入超过 16000 字符");if(!action.equals("clear")&&!a.optBoolean("clear",true)){if(n.isPassword())throw new IOException("密码框不支持读取后追加，请替换输入或由用户输入");value=String.valueOf(n.getText()==null?"":n.getText())+value;}Bundle b=new Bundle();b.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,value);ok=n.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT,b);}
                    else if(action.equals("scroll"))ok=n.performAction(a.optString("direction","forward").equals("backward")?AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD:AccessibilityNodeInfo.ACTION_SCROLL_FORWARD);
                    else if(action.equals("click")||action.equals("long_click")){if(!a.optBoolean("confirm_sensitive",false)){String hit=matchSensitive(text(n.getText()),text(n.getContentDescription()),a.optString("target"));if(!hit.isEmpty()){finish.done(new JSONObject().put("ok",false).put("requiresConfirmation",true).put("sensitiveMatch",hit).put("error","检测到高风险敏感操作（「"+hit+"」），请先调用 ask_user 向用户确认后再传入 confirm_sensitive=true 执行"));return;}}int act=action.equals("click")?AccessibilityNodeInfo.ACTION_CLICK:AccessibilityNodeInfo.ACTION_LONG_CLICK;AccessibilityNodeInfo click=AccessibilityNodeInfo.obtain(n);try{for(int i=0;i<5;i++){if((act==AccessibilityNodeInfo.ACTION_CLICK?click.isClickable():click.isLongClickable()))break;AccessibilityNodeInfo parent=click.getParent();if(parent==null)break;click.recycle();click=parent;}ok=click.performAction(act);}finally{click.recycle();}}
                    else throw new IOException("不支持的 App 操作");after(ticket,action,ok,finish,180);
                }finally{n.recycle();}
            }finally{root.recycle();}
        }catch(Exception e){operationId="";throw e;}
    }
    private void after(int ticket,String action,boolean accepted,Result finish,long delay){main.postDelayed(()->{if(!armed||generation!=ticket){finish.done(failure("操控已暂停，动作结果请检查；未自动重试"));return;}try{JSONObject r;try{r=observe();}catch(Exception e){r=new JSONObject().put("notice",e.getMessage());}r.put("ok",accepted).put("action",action).put("actionAccepted",accepted);if(!accepted)r.put("error","目标未接受该操作");finish.done(r);}catch(Exception e){finish.done(failure(e.getMessage()));}},delay);}
    private void verifyCapture(int ticket,JSONObject snapshot,int epoch)throws Exception{
        guard();if(generation!=ticket||scrollEpoch!=epoch)throw new IOException("截图期间界面已变化，请重新观察");
        AccessibilityNodeInfo root=foreground();try{DisplayMetrics d=screen();JSONObject viewport=snapshot.getJSONObject("viewport");if(!snapshot.getString("package").equals(String.valueOf(root.getPackageName()))||snapshot.getInt("window")!=root.getWindowId()||viewport.getInt("width")!=d.widthPixels||viewport.getInt("height")!=d.heightPixels)throw new IOException("截图期间 App 或屏幕已变化，请重新观察");}finally{root.recycle();}
    }
    private void screenshot(int ticket,JSONObject snapshot,int epoch,boolean withSom,List<SomMark> marksSnapshot,boolean isGrid,Result finish){
        takeScreenshot(Display.DEFAULT_DISPLAY,getMainExecutor(),new TakeScreenshotCallback(){
            public void onFailure(int code){finish.done(failure("系统截图未成功（"+code+"），受保护窗口不会绕过限制"));}
            public void onSuccess(ScreenshotResult result){
                try{verifyCapture(ticket,snapshot,epoch);}catch(Exception e){result.getHardwareBuffer().close();finish.done(failure(e.getMessage()));return;}
                // Pixel conversion, SoM overlay rendering, compression and disk writes must never block the UI thread.
                captures.execute(()->{
                    File file=null;Bitmap image=null,pixels=null;String error=null;
                    try{
                        image=Bitmap.wrapHardwareBuffer(result.getHardwareBuffer(),result.getColorSpace());if(image==null)throw new IOException("截图无法解码");
                        pixels=image.copy(Bitmap.Config.ARGB_8888,withSom);if(pixels==null)throw new IOException("截图像素无法读取");
                        if(withSom&&marksSnapshot!=null&&!marksSnapshot.isEmpty()){drawSomOverlay(pixels,marksSnapshot,isGrid);}
                        File dir=new File(getCacheDir(),"app-captures");if(!dir.isDirectory()&&!dir.mkdirs())throw new IOException("无法创建截图目录");file=new File(dir,UUID.randomUUID()+".png");
                        try(OutputStream out=new FileOutputStream(file)){if(!pixels.compress(Bitmap.CompressFormat.PNG,100,out))throw new IOException("截图编码失败");}
                    }catch(Exception e){error=e.getMessage();}finally{if(pixels!=null)pixels.recycle();if(image!=null)image.recycle();result.getHardwareBuffer().close();}
                    final File saved=file;final String failed=error;
                    main.post(()->{boolean delivered=false;try{if(failed!=null)throw new IOException(failed);verifyCapture(ticket,snapshot,epoch);snapshot.put("captureFile",saved.getAbsolutePath());finish.done(snapshot);delivered=true;}catch(Exception e){finish.done(failure(e.getMessage()));}finally{if(!delivered&&saved!=null)saved.delete();}});
                });
            }
        });
    }
    private static JSONObject failure(String message){try{return new JSONObject().put("ok",false).put("error",message).put("executionState","unconfirmed");}catch(JSONException e){return new JSONObject();}}
}
