import {encodeState,frameQueue} from './background.js';
import { MobileBrowser } from './mobile-browser.js';
import { createEngine } from './engine.js';
import { MobileBuffer } from './platform.js';
import {installViewport} from './ui/viewport.js';
import { createClient,LOCAL_TOOLS } from './client.js';
import {createExtensions} from './extensions.js';
import { initStudio } from './ui/studio.js';
import { setTimeout, clearTimeout, fireTimer } from './native-clock.js';
import { createClientStream } from './client-stream.js';
import { createProviders } from './providers.js';
import {createCoordinator} from './coordination.js';
import {createAgentTools,createWebSearch} from './agent-tools.js';
import {createMemory} from './memory.js';
import {createPluginRuntime} from './plugin-runtime.js';
import {createAutomationEngine} from './automations.js';
import {distillToolResult} from './web-distill.js';
import {loadPrefs} from './preferences.js';
globalThis.Buffer = MobileBuffer;
let sequence = 0;
const statePending = new Map();
const saveLocal = (channel, raw) => new Promise((resolve, reject) => {
  if (!NativeBridge.saveLocalState) { resolve((channel === 'client' ? NativeBridge.saveClientState?.(raw) : NativeBridge.saveState?.(raw)) ?? false); return; }
  const id = ++sequence;
  const timer = setTimeout(() => { statePending.delete(id); reject(new Error('保存本机记录超时，请检查存储状态。')); }, 30000);
  statePending.set(id, { resolve, timer });
  NativeBridge.saveLocalState(id, channel, raw);
});
let providerInitial={};try{providerInitial=JSON.parse(NativeBridge.loadProviders?.()||'{}');}catch{}
const providers=createProviders({initial:providerInitial,save:raw=>saveLocal('provider',raw),onChange:state=>window.StudioUI?.providerState(state)});
const pending = new Map();
const workspacePending = new Map(), clientRequests = new Map();
const workspace = (operation, argument = {}) => {
  let payload = argument;
  let toolName = '';
  const dataSaverEnabled = loadPrefs().dataSaver !== false;
  if (operation === 'tool.execute' && argument && typeof argument === 'object') {
    toolName = String(argument.name || '');
    if ((toolName === 'app_control' || toolName === 'virtual_display') && argument.args && typeof argument.args === 'object' && argument.args.data_saver === undefined) {
      payload = { ...argument, args: { ...argument.args, data_saver: dataSaverEnabled } };
    }
  }
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { workspacePending.delete(id); reject(new Error('本机操作等待超时，请检查工具记录再重试。')); }, ['runtime.ensure', 'runtime.test', 'tool.execute','extension.stdio.open'].includes(operation) ? 1200000 : (operation.startsWith('account.')||operation==='network.test')?120000:20000);
    const wrappedResolve = (value) => {
      try {
        if (operation === 'tool.execute' && dataSaverEnabled && (toolName === 'browser' || toolName === 'web_search' || toolName === 'web_fetch')) {
          resolve(distillToolResult(toolName, value, { dataSaver: true }));
          return;
        }
      } catch {}
      resolve(value);
    };
    workspacePending.set(id, {resolve:wrappedResolve,reject,timer});
    if (!NativeBridge.workspaceRequest) { clearTimeout(timer); workspacePending.delete(id); reject(new Error('此界面需要 v2 原生运行时')); return; }
    NativeBridge.workspaceRequest(id, operation, JSON.stringify(payload));
  });
};
const rpc = (operation, argument) => new Promise((resolve, reject) => {
  const id = ++sequence;
  const timer = setTimeout(() => { pending.delete(id); reject(Object.assign(new Error('Android WebView 操作超时。'), { code: 'android_webview_timeout', status: 504 })); }, operation === 'navigate' ? 35000 : 10000);
  pending.set(id, { resolve, reject, timer });
  NativeBridge.request(id, operation, JSON.stringify(argument));
});
const backend = new MobileBrowser(rpc);
let initialState = {};
let stateSaveFailed = false;
try { initialState = JSON.parse(NativeBridge.loadState?.() || '{}'); } catch {}
const engine = createEngine(backend, (id, kind, payload) => {
  const target = clientRequests.get(id);
  if (target) {
    if (kind === 'response') { clientRequests.delete(id); if (payload.status >= 400) target.reject(new Error(payload.body.error?.message || '模型请求失败')); else target.resolve(payload.body); }
    else if(kind==='data'){try{target.stream.push(payload.text);}catch(error){clientRequests.delete(id);target.reject(error);engine.cancel(id,false);}}
    else if(kind==='end'){clientRequests.delete(id);try{target.resolve(target.stream.finish());}catch(error){target.reject(error);}}
    return;
  }
  NativeBridge.response(id, kind, JSON.stringify(payload));
}, {
  initialState,
  previewEnabled:id=>clientRequests.has(id),
  onDraft:(id,draft)=>{try{clientRequests.get(id)?.onProgress?.(draft);}catch{}},
  saveState: NativeBridge.saveLocalState || NativeBridge.saveState ? value => {
    void encodeState(value).then(raw=>saveLocal('engine',raw)).catch(() => false).then(ok => {
      if (!ok && !stateSaveFailed) NativeBridge.reportUi?.('taskNotice', JSON.stringify({ message: '本机记录保存失败，当前任务仍可运行；请查看连接诊断。' }));
      stateSaveFailed = !ok;
    });
  } : undefined,
  onTaskState: state => NativeBridge.reportUi?.('tasks', JSON.stringify(state)),
  strictAgent: () => NativeBridge.agentStrict?.() ?? true,
  defaultWebSearch: () => NativeBridge.searchDefault?.() ?? true,
  onConversationState: state => NativeBridge.reportUi?.('conversations', JSON.stringify(state)),
});
let clientState = {};
try { clientState = JSON.parse(NativeBridge.loadClientState?.() || '{}'); } catch {}
const requestWeb=(id,body,onProgress,requestKey)=>new Promise((resolve,reject)=>{clientRequests.set(id,{resolve,reject,onProgress,stream:createClientStream()});engine.receive({id,path:'/v1/chat/completions',body,requestKey});});
const interactions=createAgentTools({search:createWebSearch({request:requestWeb,cancel:id=>engine.cancel(id,false),evidence:text=>backend.searchEvidence(text),nativeSearch:(id,q,ori)=>providers.search(id,q,ori)}),onQuestion:value=>window.StudioUI?.questionState(value)});
const extensions=createExtensions({native:workspace,onChange:value=>window.StudioUI?.extensionState?.(value)});
const memory=createMemory({onChange:value=>window.StudioUI?.memoryState?.(value)});
const coordinator=createCoordinator({providers,requestWeb,cancelWeb:id=>engine.cancel(id,false),native:workspace,interactions,tools:LOCAL_TOOLS,onUpdate:(event,persist)=>client.coordinationState(event,persist)});
const pluginRuntime=createPluginRuntime();
async function runUiSubagent(id,args,context){
  const goal=String(args?.goal||'').trim();
  if(!goal)throw new Error('请提供 ui_subagent 的任务目标 goal');
  const project=context?.session?.project||'default';
  const maxSteps=Math.max(2,Math.min(16,Number(args?.max_steps)||10));
  const useVd=Boolean(args?.use_virtual_display);
  const subTools=LOCAL_TOOLS.filter(t=>['app_control','virtual_display','device_notifications','ask_user'].includes(t.function?.name));
  const messages=[
    {role:'system',content:'你是 Inkvoy 的独立视觉控屏子代理（Phone-Use Sub-Agent）。请使用 app_control(som_screenshot + mark) 或 virtual_display 完成用户目标，遇验证码调用 device_notifications(latest_otp)，遇高危拦截先用 ask_user 确认。完成后直接用简洁中文总结操作结果，不要输出多余废话。'},
    {role:'user',content:`任务目标：${goal}${args?.package?`\n目标应用包名：${args.package}`:''}${useVd?'\n优先使用 virtual_display 虚拟副屏后台操作，结束后销毁副屏。':''}`}
  ];
  const visionProfile=providers.profileForRole?.('vision')||providers.current();
  let stepsUsed=0,finalText='';
  for(let step=1;step<=maxSteps;step++){
    stepsUsed=step;
    const reqId=`${id}-sub-${step}`;
    const body={model:visionProfile?.model||'deepseek-web',messages,tools:subTools,stream:true};
    const resp=visionProfile
      ? await providers.request(reqId,body,()=>{},visionProfile)
      : await requestWeb(reqId,{...body,conversation_id:`studio-uisub-${id}`,stream:false,web_search:false,reasoning_effort:'off',bridge_output_mode:'stable'},()=>{});
    const msg=resp?.choices?.[0]?.message;
    if(!msg)break;
    messages.push({role:'assistant',content:msg.content||'',...(msg.tool_calls?.length?{tool_calls:msg.tool_calls}:{})});
    if(!msg.tool_calls?.length){finalText=String(msg.content||'').trim();break;}
    for(const call of msg.tool_calls){
      const tName=call.function?.name||'';
      let tArgs={};try{tArgs=JSON.parse(call.function?.arguments||'{}');}catch{}
      let tRes;
      try{
        if(tName==='ask_user')tRes=await interactions.run(`${reqId}-${call.id}`,tName,tArgs,context);
        else tRes=await workspace('tool.execute',{id:`${reqId}-${call.id}`,project,name:tName,args:tArgs});
      }catch(err){tRes={ok:false,error:err?.message||String(err)};}
      messages.push({role:'tool',tool_call_id:call.id,content:JSON.stringify(tRes).slice(0,12000)});
      if(tRes?.attachment?.dataUrl){
        messages.push({role:'user',content:[{type:'text',text:`[子代理第 ${step} 步画面截屏]`},{type:'image_url',image_url:{url:tRes.attachment.dataUrl}}]});
      }
    }
  }
  return {ok:true,stepsUsed,package:args?.package||'',summary:finalText||`视觉子代理已完成 ${stepsUsed} 步操作`};
}
const extraSystemTools={
  supports:name=>name==='shizuku_shell'||name==='lsposed_status'||name==='lsp_status'||name==='ui_subagent'||pluginRuntime.hasTool(name),
  async run(id,name,args,context){
    const hookCtx=await pluginRuntime.runHook('beforeTool',{id,name,args});
    const finalArgs=hookCtx?.args||args;
    let res;
    if(name==='shizuku_shell')res=await workspace('shizuku.exec',{command:finalArgs.command});
    else if(name==='lsposed_status'||name==='lsp_status')res=await workspace('lsposed.status',{});
    else if(name==='ui_subagent')res=await runUiSubagent(id,finalArgs,context);
    else if(pluginRuntime.hasTool(name))res=await pluginRuntime.runTool(name,finalArgs,{session:context?.session,native:workspace});
    else throw new Error('未知系统工具');
    const after=await pluginRuntime.runHook('afterTool',{id,name,args:finalArgs,result:res});
    return after?.result!==undefined?after.result:res;
  },
  cancel:()=>false
};
const agentTools={...interactions,cancelPreparation:()=>extensions.cancelPreparation(),supports:name=>memory.supports(name)||extraSystemTools.supports(name)||coordinator.supports(name)||extensions.supports(name)||interactions.supports(name),run:async(id,name,args,context)=>{const raw=await(memory.supports(name)?memory.run(id,name,args,context):extraSystemTools.supports(name)?extraSystemTools.run(id,name,args,context):coordinator.supports(name)?coordinator.run(id,name,args,context):extensions.supports(name)?extensions.run(id,name,args,context):interactions.run(id,name,args,context));return (name==='web_search'||name==='web_fetch'||name==='browser')?distillToolResult(name,raw,{dataSaver:loadPrefs().dataSaver!==false}):raw;},cancel:id=>coordinator.cancel(id)||extensions.cancel(id)||interactions.cancel(id)};
const renderClient=frameQueue(state=>window.StudioUI?.render(state));
const client = createClient({
  modelInfo:()=>providers.current()?{name:providers.current().name,model:providers.current().model,source:'api',provider:{...providers.current()}}:{name:'DeepSeek',model:'deepseek-web',source:'web'},
  initialState:clientState, native:workspace,agentTools,coordinationInfo:work=>coordinator.catalog(work),
  toolCatalog:async context=>[...LOCAL_TOOLS,...pluginRuntime.getToolSchemas(),...await extensions.listTools(context)],extensionInstructions:()=>extensions.skillHints(),activeSkills:()=>extensions.activeSkills(),ensureExtensions:()=>extensions.ensureLoaded(),memoryPrompt:()=>memory.promptBlock(),enableSkillPlugin:id=>extensions.pluginToggle(id,true),
  request:(id,body,onProgress,connection)=>connection?.source==='api'?providers.request(id,body,onProgress,connection.provider):requestWeb(id,body,onProgress),
  generateTitle:async(messages)=>{const raw=await providers.quickComplete(messages);if(raw)return raw;try{const r=await requestWeb('title-'+Date.now(),{model:'deepseek-web',conversation_id:'studio-title-'+Date.now(),messages,stream:false,web_search:false,reasoning_effort:'off',bridge_output_mode:'stable'},()=>{});return String(r?.choices?.[0]?.message?.content||'').trim();}catch{return null;}},
  cancel:id=>{if(!providers.cancel(id))engine.cancel(id,false);},serialize:encodeState,saveState:raw=>saveLocal('client', raw),
  confirmToolExecution:(risk,session)=>window.StudioUI?.confirmHighRisk?window.StudioUI.confirmHighRisk(risk,session):Promise.resolve('once'),
  onChange:state=>{
    if(state.active)renderClient(state);else renderClient.flush(state);
    try{
      if(globalThis.NativeBridge?.reportTaskProgress){
        const cur=state.sessions?.find(x=>x.id===state.selected);
        const running=Boolean(state.active);
        const prevRunning=Boolean(globalThis.__ivPrevRunning);
        const now=Date.now();
        if(running&&cur){
          const step=cur.step||1;
          const toolName=cur.tool?.name?` · ${cur.tool.name}`:'';
          const elapsed=cur.generationStartedAt?` · ${Math.max(1,Math.round((now-cur.generationStartedAt)/1000))}s`:'';
          const title=cur.title?`Inkvoy · ${cur.title.slice(0,22)}`:'Inkvoy 任务运行中';
          const statusTxt=cur.status==='tools'?`第 ${step} 步 · 执行工具${toolName}`:cur.status==='compacting'?'正在智能压缩上下文…':`第 ${step} 步 · 思考与生成中${elapsed}`;
          if(!prevRunning||statusTxt!==globalThis.__ivLastNotifTxt||now-(globalThis.__ivLastNotifAt||0)>=2500){
            globalThis.__ivLastNotifTxt=statusTxt;globalThis.__ivLastNotifAt=now;
            NativeBridge.reportTaskProgress(title,statusTxt,true,false);
          }
        }else if(prevRunning){
          const st=cur?.status||'completed';
          const title=cur?.title?cur.title.slice(0,26):'Inkvoy';
          const alertMsg=st==='needs_input'?'任务等待你的确认或补充信息':st==='failed'?'任务执行遇到问题，请点击查看':st==='budget'?'已达本轮步数上限，点击继续':st==='cancelled'?'任务已停止':'任务已完成，点击查看结果';
          const shouldAlert=st!=='cancelled';
          globalThis.__ivLastNotifTxt='';
          NativeBridge.reportTaskProgress(shouldAlert?`Inkvoy · ${title}`:'Inkvoy',shouldAlert?alertMsg:'本机接口 127.0.0.1:8787 · 点击查看网页与状态',false,shouldAlert);
        }
        globalThis.__ivPrevRunning=running;
      }
    }catch{}
  },
});
let inspecting = false;
globalThis.AndroidEngine = {
  computerOpen:()=>window.BridgeDashboard?.navigate('computer'),
  importChatSession(rawJson){
    try{
      const res=client.importSession(rawJson);
      if(document.body)document.body.classList.remove('sidebar-open');
      window.BridgeDashboard?.navigate('chat');
      const msg=res.count>1?`已恢复 ${res.count} 个会话`:`已恢复会话「${res.session.title}」`;
      window.StudioUI?.toast?.(msg)||NativeBridge.toast?.(msg);
    }catch(e){
      const err='恢复会话失败：'+(e?.message||'无效的 JSON 文件');
      window.StudioUI?.toast?.(err)||NativeBridge.toast?.(err);
    }
  },
  receive: request => engine.receive(request), cancel: id => engine.cancel(id), cancelAll: () => { void client.stop(); engine.cancelAll(); },
  resetConversations() { NativeBridge.reportUi?.('conversationReset', JSON.stringify({ ok: engine.resetConversations() })); },
  async taskAction(action, id) {
    let ok = false;
    try {
      if (action === 'task-cancel') ok = engine.cancelTask(id);
      else if (action === 'task-retry') ok = engine.retryTask(id);
      else if (action === 'session-open') ok = await engine.openSession(id);
      else if (action === 'session-forget') ok = engine.forgetSession(id);
      else if (action === 'task-result') { BridgeDashboard.showResult(engine.taskResult(id)); return; }
    } catch {}
    NativeBridge.reportUi?.('taskNotice', JSON.stringify({ message: ok ? action === 'task-retry' ? '已加入重试队列' : action === 'task-cancel' ? '正在取消请求' : action === 'session-forget' ? '已解除关联，网页历史保留' : '已打开会话' : '当前状态无法执行此操作，请查看任务详情' }));
  },
  async inspect() {
    if (inspecting) return;
    inspecting = true;
    NativeBridge.reportUi?.('inspectionStart', '{}');
    try { NativeBridge.reportUi?.('inspection', JSON.stringify(await backend.status())); }
    catch { NativeBridge.reportUi?.('inspectionError', '{}'); }
    finally { inspecting = false; }
  },
  timer: fireTimer,
  stateSaved(id, ok) { const target = statePending.get(id); if (!target) return; clearTimeout(target.timer); statePending.delete(id); target.resolve(ok === true); },
  workspaceRpc(id, response) { const target=workspacePending.get(id);if(!target)return;clearTimeout(target.timer);workspacePending.delete(id);if(response.ok)target.resolve(response.value);else target.reject(new Error(response.error?.message||'本机操作失败')); },
  nativeEvent:event=>{
    if(event?.type==='assist-screen'){
      window.BridgeDashboard?.navigate('chat');
      const inp=document.getElementById('chat-input');
      if(inp){
        const pkg=event?.value?.pkg||'';
        inp.value=pkg?`请看当前屏幕（${pkg}）并帮我：`:'请使用视觉控屏观察当前屏幕并帮我：';
        inp.dispatchEvent(new Event('input',{bubbles:true}));
        inp.focus();
      }
      return;
    }
    client.output(event);extensions.event(event);window.StudioUI?.nativeEvent(event);
  },
  providerEvent:(id,value)=>providers.event(id,value),
  rpc(id, response) {
    const target = pending.get(id); if (!target) return;
    clearTimeout(target.timer); pending.delete(id);
    if (response.ok) target.resolve(response.value);
    else target.reject(Object.assign(new Error(response.error?.message || 'Android WebView 操作失败。'), { code: response.error?.code || 'PAGE_CHANGED', status: response.error?.status || 502 }));
  },
};
try {
  const automations=createAutomationEngine({
    pollNotifications:()=>workspace('notification.list',{limit:8}),
    onTrigger:async(rule,evt)=>{
      const extra=evt?.notification?`\n[触发通知] ${evt.notification.appName||evt.notification.package}: ${evt.notification.title||''} ${evt.notification.text||''}`:'';
      await client.send(`[自动化规则 · ${rule.name}]\n${rule.prompt}${extra}`);
    }
  });
  automations.start();
  initStudio({client,native:workspace,providers,agentTools,extensions,memory,pluginRuntime,automations});
  installViewport();
  BridgeDashboard.navigate('chat');
  NativeBridge.ready();
  engine.publishState();
  void extensions.load().catch(() => {});
} catch (error) {
  // Native fallback remains usable even if the packaged UI cannot boot.
  NativeBridge.startupError?.(String(error?.message || '界面初始化失败').slice(0, 240));
  throw error;
}
