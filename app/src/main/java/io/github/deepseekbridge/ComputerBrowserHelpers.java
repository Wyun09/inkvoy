package io.github.deepseekbridge;

import android.view.KeyEvent;
import java.util.Locale;

/**
 * Pure static helpers and DevTools hook script extracted from ComputerBrowser.
 */
final class ComputerBrowserHelpers {
    private ComputerBrowserHelpers() {}

    static final int MAX_DEVTOOLS_LOGS = 120;

    static final String DEVTOOLS_HOOK_JS =
        "(function(){if(globalThis.__inkvoyDevtoolsInstalled)return;globalThis.__inkvoyDevtoolsInstalled=true;"+
        "var store=globalThis.__inkvoyDevtools={net:[],err:[]};"+
        "function push(arr,item){arr.push(item);if(arr.length>100)arr.shift();}"+
        "if(typeof window.fetch==='function'){var origFetch=window.fetch;window.fetch=function(input,init){"+
        "var t0=Date.now();var url=typeof input==='string'?input:(input&&input.url?input.url:String(input));"+
        "var method=(init&&init.method)||(input&&input.method)||'GET';"+
        "return origFetch.apply(this,arguments).then(function(res){"+
        "push(store.net,{method:String(method).toUpperCase(),url:String(url).slice(0,500),status:res.status,ok:res.ok,durationMs:Date.now()-t0,ts:Date.now()});return res;"+
        "},function(err){"+
        "push(store.net,{method:String(method).toUpperCase(),url:String(url).slice(0,500),status:0,ok:false,error:String(err&&err.message||err).slice(0,240),durationMs:Date.now()-t0,ts:Date.now()});throw err;"+
        "});};}"+
        "if(typeof XMLHttpRequest==='function'){var oOpen=XMLHttpRequest.prototype.open,oSend=XMLHttpRequest.prototype.send;"+
        "XMLHttpRequest.prototype.open=function(m,u){this.__ivM=String(m||'GET').toUpperCase();this.__ivU=String(u||'').slice(0,500);return oOpen.apply(this,arguments);};"+
        "XMLHttpRequest.prototype.send=function(){var xhr=this,t0=Date.now();"+
        "xhr.addEventListener('loadend',function(){push(store.net,{method:xhr.__ivM||'GET',url:xhr.__ivU||'',status:xhr.status||0,ok:xhr.status>=200&&xhr.status<400,durationMs:Date.now()-t0,ts:Date.now()});});"+
        "return oSend.apply(this,arguments);};}"+
        "window.addEventListener('error',function(e){push(store.err,{level:'ERROR',message:String(e.message||'Script error').slice(0,600),source:String(e.filename||'').slice(0,240),line:e.lineno||0,ts:Date.now()});});"+
        "window.addEventListener('unhandledrejection',function(e){var r=e&&e.reason;push(store.err,{level:'ERROR',message:'UnhandledRejection: '+String(r&&r.message||r||'').slice(0,500),source:'',line:0,ts:Date.now()});});"+
        "})();";

    static String actionLabel(String action) {
        switch (action) {
            case "open": return "AI 正在打开网页";
            case "observe": return "AI 正在观察页面";
            case "move": return "AI 正在移动光标";
            case "click": return "AI 正在点击";
            case "type": return "AI 正在输入";
            case "clear":
            case "delete": return "AI 正在删除文本";
            case "zoom": return "AI 正在缩放";
            case "key": return "AI 正在按键";
            case "scroll": return "AI 正在滚动";
            case "script": return "AI 正在执行网页脚本";
            default: return "AI 正在浏览";
        }
    }

    static int keyCode(String key) {
        switch (key.toUpperCase(Locale.ROOT)) {
            case "ENTER": return KeyEvent.KEYCODE_ENTER;
            case "TAB": return KeyEvent.KEYCODE_TAB;
            case "ESCAPE": return KeyEvent.KEYCODE_ESCAPE;
            case "BACKSPACE": return KeyEvent.KEYCODE_DEL;
            case "DELETE": return KeyEvent.KEYCODE_FORWARD_DEL;
            case "ARROWUP": return KeyEvent.KEYCODE_DPAD_UP;
            case "ARROWDOWN": return KeyEvent.KEYCODE_DPAD_DOWN;
            case "ARROWLEFT": return KeyEvent.KEYCODE_DPAD_LEFT;
            case "ARROWRIGHT": return KeyEvent.KEYCODE_DPAD_RIGHT;
            case "HOME": return KeyEvent.KEYCODE_MOVE_HOME;
            case "END": return KeyEvent.KEYCODE_MOVE_END;
            default: return -1;
        }
    }
}
