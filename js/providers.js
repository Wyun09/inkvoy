import Ajv from 'ajv';
import Ajv2019 from 'ajv/dist/2019.js';
import Ajv2020 from 'ajv/dist/2020.js';
import {LOCAL_TOOLS} from './client.js';
import {randomUUID} from './platform.js';
import {createClientStream} from './client-stream.js';
import {setTimeout,clearTimeout} from './native-clock.js';
import {createResponsesStream,toResponses} from './responses.js';
import {normalizeCatalog,normalizeEfforts,requestEffort} from './reasoning.js';
export function normalizeEndpoint(value,models=false){
 const u=new URL(String(value).trim());if(!['http:','https:'].includes(u.protocol)||!u.hostname||u.username||u.password||u.hash||u.href.length>4096)throw new Error('请输入完整的 HTTP(S) API 地址');
 let path=u.pathname.replace(/\/+$/,'');if(!path)path='/v1';if(path.endsWith('/chat/completions'))path=path.slice(0,-17);u.pathname=path+(models?'/models':'/chat/completions');return u.href;
}
import { parseKeyPool } from './key-pool.js';
export { parseKeyPool };
export function validateProfile(value){const account=value.kind==='openai-account';const p={id:String(value.id||randomUUID()),name:String(value.name||(account?'ChatGPT':'自定义 API')).trim().slice(0,50),endpoint:account?'https://api.openai.com/v1':String(value.endpoint||'').trim(),model:String(value.model||'').trim(),key:account?'':String(value.key||'').trim(),reasoning:account||!!value.reasoning,modelCapabilities:normalizeCatalog(value.modelCapabilities),...(Number.isFinite(value.catalogCheckedAt)?{catalogCheckedAt:value.catalogCheckedAt}:{}),...(value.reasoningConfig?.model===value.model&&value.reasoningConfig?.source==='manual'?{reasoningConfig:{model:value.model,source:'manual',levels:normalizeEfforts(value.reasoningConfig.levels)}}:{}),vision:account||!!value.vision,...(Number.isInteger(value.contextWindow)&&value.contextWindow>=8192&&value.contextWindow<=2000000?{contextWindow:value.contextWindow}:{}),...(account?{kind:'openai-account',accountId:String(value.accountId||'')}:{} )};normalizeEndpoint(p.endpoint);if(account&&!p.accountId)throw new Error('请先选择已登录的 ChatGPT 账号');if(!p.model||p.model.length>160)throw new Error('请填写模型 ID');if(p.key.length>4096||/[\r\n]/.test(p.key))throw new Error('API 密钥格式不正确');return p;}
const validators=new WeakMap();
export function validateProviderCompletion(response,requestId,tools=LOCAL_TOOLS){
 const message=response?.choices?.[0]?.message;if(!message||message.role!=='assistant'||message.content!=null&&typeof message.content!=='string')throw new Error('接口没有返回有效的 assistant 消息');
 if(response.choices[0].finish_reason==='length'&&message.tool_calls?.length)throw new Error('工具参数被模型输出上限截断，未执行工具');
 if(message.tool_calls){if(!Array.isArray(message.tool_calls)||message.tool_calls.length>32)throw new Error('接口返回的工具调用数量不正确');if(!validators.has(tools)){validators.set(tools,new Map(tools.map(t=>{const schema=t.function.parameters||{type:'object'},dialect=String(schema.$schema||''),Validator=dialect.includes('2020-12')?Ajv2020:dialect.includes('2019-09')?Ajv2019:Ajv;return [t.function.name,{check:new Validator({strict:false,allErrors:false,validateFormats:false,coerceTypes:true,removeAdditional:true,useDefaults:true}).compile(schema),required:new Set(Array.isArray(schema.required)?schema.required:[])}];})));}
  const ids=new Set();for(const [index,call]of message.tool_calls.entries()){
   if(!call||typeof call!=='object')throw new Error('接口返回了无效工具调用结构');
   if(!call.type)call.type='function';
   if(!call.id||ids.has(call.id))call.id=requestId+'-raw-'+index;
   const rawArgs=typeof call.function?.arguments==='string'&&call.function.arguments.trim()?call.function.arguments:'{}';
   let args;try{args=JSON.parse(rawArgs);}catch{throw new Error('接口返回的工具参数不是完整 JSON');}
   if(args===null||typeof args!=='object'||Array.isArray(args))args={};
   const entry=validators.get(tools).get(call.function?.name);
   if(!entry)throw new Error(`接口调用了未注册的工具「${call.function?.name||'unknown'}」`);
   // Strip null/undefined on optional fields before schema validation (common on DeepSeek/Flash models)
   for(const k of Object.keys(args)){if((args[k]===null||args[k]===undefined)&&!entry.required.has(k))delete args[k];}
   if(!entry.check(args))throw new Error(`工具「${call.function.name}」参数校验未通过，未执行本机操作`);
   call.function.arguments=JSON.stringify(args);
   ids.add(call.id);call.id=requestId+'-tool-'+index;
  }
 }
 if(!message.content&&!message.tool_calls?.length)throw new Error('接口返回了空回答');const hit=response.usage?.prompt_cache_hit_tokens??response.usage?.prompt_tokens_details?.cached_tokens;response.usage_meta={source:'custom_api',usage:response.usage||null,cache:{status:Number.isFinite(hit)?hit>0?'hit':'miss':'unknown',tokens_reported:Number.isFinite(hit),...(Number.isFinite(hit)?{hit_tokens:hit}:{})}};return response;
}
export function createProviders({native=globalThis.NativeBridge,save,initial={},onChange=()=>{}}){
 let profiles=[];for(const p of (Array.isArray(initial.profiles)?initial.profiles:[]).slice(0,8))try{profiles.push(validateProfile(p));}catch{}
 let selected=profiles.some(p=>p.id===initial.selected)?initial.selected:'web',saving=Promise.resolve();const pending=new Map();
 const current=()=>profiles.find(p=>p.id===selected);
 const snapshot=()=>({selected,profiles:profiles.map(({key,...p})=>({...p,hasKey:!!key}))});
 const commit=change=>{const work=saving.catch(()=>{}).then(async()=>{const [next,choice]=change();const raw=JSON.stringify({version:1,selected:choice,profiles:next});if(await save(raw)===false)throw new Error('模型配置无法加密保存，请检查本机存储');profiles=next;selected=choice;onChange(snapshot());});saving=work;return work;};
 async function upsert(value){const p=validateProfile(value);await commit(()=>{const next=profiles.filter(item=>item.id!==p.id);if(next.length>=8)throw new Error('最多保存 8 个自定义接口');next.push(p);return [next,p.id];});return p.id;}
 async function select(id){await commit(()=>{if(id!=='web'&&!profiles.some(p=>p.id===id))throw new Error('此接口配置已不存在');return [profiles,id];});}
 async function remove(id){await commit(()=>[profiles.filter(p=>p.id!==id),selected===id?'web':selected]);}
 const keyCursor=new Map(),keyCooldown=new Map();
 function pickPoolKey(profile){
  const pool=parseKeyPool(profile?.key);
  if(pool.length<=1)return pool[0]||'';
  const pid=profile.id||profile.endpoint||'default';
  const now=Date.now();
  const startIdx=(keyCursor.get(pid)||0)%pool.length;
  for(let i=0;i<pool.length;i++){
   const idx=(startIdx+i)%pool.length;
   const k=pool[idx];
   if((keyCooldown.get(k)||0)<=now){keyCursor.set(pid,(idx+1)%pool.length);return k;}
  }
  keyCursor.set(pid,(startIdx+1)%pool.length);
  return pool[startIdx];
 }
 function markKeyRateLimited(key){if(key)keyCooldown.set(key,Date.now()+60000);}
 function start(id,profile,body,onProgress,operation='chat',background=false){
  return new Promise((resolve,reject)=>{if(!native?.providerRequest){reject(new Error('请更新应用后使用自定义接口'));return;}const activeKey=pickPoolKey(profile);const pool=parseKeyPool(profile?.key);const stream=createClientStream(),timer=setTimeout(()=>{pending.delete(id);native.providerCancel?.(id);reject(new Error('自定义接口请求超时'));},operation==='models'?20000:600000);const redact=text=>{let value=String(text||'接口请求失败');for(const k of pool)if(k)value=value.split(k).join('[已隐藏]');return value.replace(/Bearer\s+[^\s"']+/gi,'Bearer [已隐藏]').slice(0,500);};pending.set(id,{resolve,reject,stream,timer,onProgress,operation,background,redact,activeKey});
   if(profile.kind==='openai-account'){pending.get(id).stream=operation==='models'?stream:createResponsesStream();pending.get(id).account=true;}
   native.providerRequest(id,JSON.stringify(profile.kind==='openai-account'?{kind:'openai-account',accountId:profile.accountId,operation,body}:{endpoint:normalizeEndpoint(profile.endpoint),key:activeKey,operation,body}));
  });
 }
 const activeRetries=new Map();
 function isTransientError(error){
  if(!error)return false;
  if(error.code==='cancelled')return false;
  if(error.retryable===true)return true;
  const msg=String(error.message||'');
  return /超时|断开|重置|连接失败|EOF|timeout|reset|HTTP (?:408|429|500|502|503|504)/i.test(msg);
 }
 async function request(id,body,onProgress,profile=current()){
  if(!profile)throw new Error('请先选择自定义接口');
  const thinkingMode=profile.kind!=='openai-account'&&Boolean(profile.reasoning||requestEffort(profile,body.reasoning_effort)||/reasoner|thinking|r1|k2\.5|kimi|qwq/i.test(profile.model||'')||body.messages.some(m=>m.role==='assistant'&&m.reasoning_content!==undefined));
  const wireMessages=thinkingMode?body.messages.map(m=>m.role==='assistant'&&m.tool_calls?.length&&m.reasoning_content===undefined?{...m,reasoning_content:''}:m):body.messages;
  const payload=profile.kind==='openai-account'?toResponses(body,profile):{model:profile.model,messages:wireMessages,stream:true,stream_options:{include_usage:true},...(Number.isInteger(body.max_tokens)&&body.max_tokens>0?{max_tokens:body.max_tokens}:{}),...(body.tools?{tools:body.tools}:{}),...(requestEffort(profile,body.reasoning_effort)?{reasoning_effort:requestEffort(profile,body.reasoning_effort)}:{})};
  const delays=[1000,2500,5000];
  const state={cancelled:false,timer:null,currentId:id};
  activeRetries.set(id,state);
  try{
   for(let attempt=0;attempt<=delays.length;attempt++){
    if(state.cancelled)throw new Error('请求已停止');
    const attemptId=attempt===0?id:id+'-r'+attempt;
    state.currentId=attemptId;
    let receivedAny=false;
    try{
     const result=await start(attemptId,profile,payload,v=>{receivedAny=true;onProgress?.(v);});
     const response=validateProviderCompletion(result,id,body.tools||[]);
     if(profile.kind==='openai-account')response.usage_meta.source='openai_account';
     return response;
    }catch(error){
     if(!state.cancelled&&attempt>=delays.length&&!receivedAny&&!body.__fallbackTried&&isTransientError(error)){
      const fbId=getFallbackId();
      const fb=fbId&&fbId!==profile.id?profiles.find(p=>p.id===fbId):null;
      if(fb){
       onProgress?.({phase:'reconnecting',content:'',reasoning:'',attempt:1,maxAttempts:1,fallbackName:fb.name||fb.model});
       return await request(id+'-fb',{...body,__fallbackTried:true},onProgress,fb);
      }
     }
     if(state.cancelled||attempt>=delays.length||receivedAny||!isTransientError(error))throw error;
     onProgress?.({phase:'reconnecting',content:'',reasoning:'',attempt:attempt+1,maxAttempts:delays.length});
     await new Promise((resolve,reject)=>{
      state.timer=setTimeout(()=>{state.timer=null;resolve();},delays[attempt]);
      state.rejectWait=reject;
     });
    }
   }
  }finally{
   if(state.timer)clearTimeout(state.timer);
   activeRetries.delete(id);
  }
 }
 async function catalog(profile,background=false){normalizeEndpoint(profile.endpoint);if(/[\r\n]/.test(profile.key||''))throw new Error('API 密钥格式不正确');const r=await start('models-'+randomUUID(),profile,{},null,'models',background);if(profile.kind==='openai-account'){const listed=r?.models??r?.data;if(!Array.isArray(listed))throw new Error('账号未返回可用模型目录，请检查计划调用权限');return normalizeCatalog(listed.filter(m=>m&&(!m.visibility||m.visibility==='list')));}if(!Array.isArray(r?.data))throw new Error('接口未提供标准模型列表，可手动填写模型 ID');return normalizeCatalog(r.data);}
 async function models(profile){const items=await catalog(profile);return profile.kind==='openai-account'?items:items.map(m=>m.id);}
 async function discover(id){const original=profiles.find(p=>p.id===id);if(!original)return;const items=await catalog(original,true);await commit(()=>{const live=profiles.find(p=>p.id===id);if(!live||live.model!==original.model||live.endpoint!==original.endpoint||live.key!==original.key||live.accountId!==original.accountId)return [profiles,selected];const found=items.find(m=>m.id===live.model),next={...live,modelCapabilities:items,catalogCheckedAt:Date.now(),...(!live.contextWindow&&found?.contextWindow?{contextWindow:found.contextWindow}:{})};return [profiles.map(p=>p.id===id?next:p),selected];});return items;}
 function event(id,value){const p=pending.get(id);if(!p)return;try{if(value.type==='data'){p.stream.push(value.text);p.onProgress?.(p.stream.preview());if(p.account&&p.stream.done){const result=p.stream.finish();clearTimeout(p.timer);pending.delete(id);native.providerCancel?.(id);p.resolve(result);}return;}if(value.type==='error'){const error=new Error(value.message||'自定义接口请求失败');error.code=value.code;error.retryable=value.retryable;throw error;}if(value.type!=='end'&&value.type!=='response')return;if(value.type==='response'&&p.account&&p.operation!=='models')p.stream.accept(value.body);const result=value.type==='response'&&!(p.account&&p.operation!=='models')?value.body:p.stream.finish();if(result?.error)throw new Error(result.error.message||'接口返回错误');clearTimeout(p.timer);pending.delete(id);p.resolve(result);}catch(error){clearTimeout(p.timer);pending.delete(id);native.providerCancel?.(id);if(/HTTP\s*429|rate[_ -]?limit/i.test(String(error?.message||'')))markKeyRateLimited(p.activeKey);const safe=new Error(p.redact(error?.message||error));safe.code=error.code;safe.retryable=error.retryable;p.reject(safe);}}
 function cancel(id){
  const retry=activeRetries.get(id);
  if(retry){retry.cancelled=true;if(retry.timer){clearTimeout(retry.timer);retry.timer=null;retry.rejectWait?.(new Error('请求已停止'));}id=retry.currentId;}
  const p=pending.get(id);if(!p)return !!retry;
  native.providerCancel?.(id);clearTimeout(p.timer);pending.delete(id);p.reject(new Error('请求已停止'));return true;
 }
 const SEARCH_STORAGE_KEY='inkvoy-search-config-v1';
 const SEARCH_LABELS={deepseek:'DeepSeek API',tavily:'Tavily',bocha:'博查 Bocha',brave:'Brave Search',serper:'Serper (Google)',custom:'自定义搜索 API'};
 function loadSearchConfig(){
  try{
   const raw=globalThis.localStorage?.getItem(SEARCH_STORAGE_KEY);
   if(!raw)return {provider:'deepseek',apiKey:'',endpoint:''};
   const parsed=JSON.parse(raw);
   const provider=SEARCH_LABELS[parsed.provider]?parsed.provider:'deepseek';
   return {provider,apiKey:String(parsed.apiKey||'').trim(),endpoint:String(parsed.endpoint||'').trim()};
  }catch{return {provider:'deepseek',apiKey:'',endpoint:''};}
 }
 let searchConfig=loadSearchConfig();
 function getSearchConfig(){return {...searchConfig};}
 function setSearchConfig(patch){
  const next={...searchConfig,...patch};
  if(!SEARCH_LABELS[next.provider])next.provider='deepseek';
  next.apiKey=String(next.apiKey||'').trim().slice(0,4096);
  next.endpoint=String(next.endpoint||'').trim().slice(0,2048);
  searchConfig=next;
  try{globalThis.localStorage?.setItem(SEARCH_STORAGE_KEY,JSON.stringify(next));}catch{}
  onChange(snapshot());
  return getSearchConfig();
 }
 function findDeepSeekProfile(){
  const cur=current();
  if(cur&&cur.kind!=='openai-account'&&cur.key&&/deepseek\.com/i.test(cur.endpoint||''))return cur;
  return profiles.find(p=>p.kind!=='openai-account'&&p.key&&/deepseek\.com/i.test(p.endpoint||''))||null;
 }
 function rawHttpSearch(id,{endpoint,method='POST',headers={},key='',body={}}){
  return new Promise((resolve,reject)=>{
   if(!native?.providerRequest){reject(new Error('当前环境不支持原生搜索请求'));return;}
   const stream=createClientStream(),timer=setTimeout(()=>{pending.delete(id);native.providerCancel?.(id);reject(new Error('联网搜索请求超时'));},30000);
   const redact=text=>{let v=String(text||'搜索请求失败');if(key)v=v.split(key).join('[已隐藏]');return v.replace(/Bearer\s+[^\s"']+/gi,'Bearer [已隐藏]').slice(0,500);};
   pending.set(id,{resolve,reject,stream,timer,onProgress:null,operation:'http-search',background:false,redact});
   native.providerRequest(id,JSON.stringify({endpoint,key,method,headers,operation:'http-search',body}));
  });
 }
 async function search(id,query,oriQuestion='',overrideCfg=null){
  const cfg=overrideCfg||searchConfig;
  const q=String(query||'').trim().slice(0,400);
  if(!q)return null;
  const prov=cfg.provider||'deepseek';
  const key=String(cfg.apiKey||'').trim();
  if(prov==='tavily'){
   if(!key)return null;
   const r=await rawHttpSearch('tavily-'+id,{endpoint:'https://api.tavily.com/search',method:'POST',headers:{'Content-Type':'application/json'},body:{api_key:key,query:q,max_results:8,search_depth:'basic'}});
   const items=(Array.isArray(r?.results)?r.results:[]).map(x=>({title:x.title||'',url:x.url||'',site_name:x.url?(()=>{try{return new URL(x.url).hostname;}catch{return '';}})():'',date:x.published_date||null,snippet:x.content||''}));
   return {raw:r,results:items,provider:'tavily',label:SEARCH_LABELS.tavily};
  }
  if(prov==='bocha'){
   if(!key)return null;
   const r=await rawHttpSearch('bocha-'+id,{endpoint:'https://api.bochaai.com/v1/web-search',method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},key,body:{query:q,count:8,summary:true}});
   const rawList=r?.data?.webPages?.value||r?.webPages?.value||r?.results||[];
   const items=(Array.isArray(rawList)?rawList:[]).map(x=>({title:x.name||x.title||'',url:x.url||'',site_name:x.siteName||x.site_name||'',date:x.datePublished||x.dateLastCrawled||null,snippet:x.summary||x.snippet||''}));
   return {raw:r,results:items,provider:'bocha',label:SEARCH_LABELS.bocha};
  }
  if(prov==='brave'){
   if(!key)return null;
   const r=await rawHttpSearch('brave-'+id,{endpoint:'https://api.search.brave.com/res/v1/web/search?count=8&q='+encodeURIComponent(q),method:'GET',headers:{'X-Subscription-Token':key,Accept:'application/json'},key});
   const rawList=r?.web?.results||r?.results||[];
   const items=(Array.isArray(rawList)?rawList:[]).map(x=>({title:x.title||'',url:x.url||'',site_name:x.profile?.name||'',date:x.age||x.page_age||null,snippet:x.description||''}));
   return {raw:r,results:items,provider:'brave',label:SEARCH_LABELS.brave};
  }
  if(prov==='serper'){
   if(!key)return null;
   const r=await rawHttpSearch('serper-'+id,{endpoint:'https://google.serper.dev/search',method:'POST',headers:{'X-API-KEY':key,'Content-Type':'application/json'},key,body:{q,num:8}});
   const rawList=r?.organic||r?.results||[];
   const items=(Array.isArray(rawList)?rawList:[]).map(x=>({title:x.title||'',url:x.link||x.url||'',site_name:x.source||'',date:x.date||null,snippet:x.snippet||''}));
   return {raw:r,results:items,provider:'serper',label:SEARCH_LABELS.serper};
  }
  if(prov==='custom'){
   const ep=String(cfg.endpoint||'').trim();
   if(!ep)return null;
   const r=await rawHttpSearch('custom-search-'+id,{endpoint:ep,method:'POST',headers:{...(key?{Authorization:'Bearer '+key}:{}),'Content-Type':'application/json'},key,body:{query:q,q,count:8}});
   const rawList=Array.isArray(r?.results)?r.results:Array.isArray(r?.data)?r.data:Array.isArray(r?.items)?r.items:Array.isArray(r?.organic)?r.organic:[];
   const items=rawList.map(x=>({title:x.title||x.name||'',url:x.url||x.link||'',site_name:x.site_name||x.siteName||x.source||'',date:x.date||x.published_date||null,snippet:x.snippet||x.summary||x.content||x.description||''}));
   return {raw:r,results:items,provider:'custom',label:SEARCH_LABELS.custom};
  }
  const dsProfile=key?{endpoint:cfg.endpoint||'https://api.deepseek.com/v1',key}:findDeepSeekProfile();
  if(!dsProfile)return null;
  const body={query:q.slice(0,128),count:8,need_content:false,...(oriQuestion?{ori_question:String(oriQuestion).trim().slice(0,128)}:{})};
  const r=await start('ds-search-'+id,dsProfile,body,null,'search',false);
  const items=Array.isArray(r?.results)?r.results:Array.isArray(r?.data)?r.data:Array.isArray(r?.items)?r.items:[];
  return {raw:r,results:items,endpoint:dsProfile.endpoint,provider:'deepseek',label:SEARCH_LABELS.deepseek};
 }
 function hasSearchApi(){
  if(searchConfig.provider==='deepseek')return Boolean(searchConfig.apiKey||findDeepSeekProfile());
  if(searchConfig.provider==='custom')return Boolean(searchConfig.endpoint);
  return Boolean(searchConfig.apiKey);
 }
 function searchProviderLabel(){
  if(!hasSearchApi())return '网页搜索';
  return SEARCH_LABELS[searchConfig.provider]||'API 搜索';
 }
 const ROLE_KEYS={fallback:'inkvoy-fallback-profile-v1',fast:'inkvoy-fast-profile-v1',vision:'inkvoy-vision-profile-v1'};
 function getRoleId(role){const k=ROLE_KEYS[role];if(!k)return '';try{return String(globalThis.localStorage?.getItem(k)||'').trim();}catch{return '';}}
 function setRoleId(role,id){const k=ROLE_KEYS[role];if(!k)return '';const v=String(id||'').trim();try{if(v)globalThis.localStorage?.setItem(k,v);else globalThis.localStorage?.removeItem(k);}catch{}onChange(snapshot());return v;}
 function profileForRole(role){const id=getRoleId(role);return (id?profiles.find(p=>p.id===id):null)||current();}
 function getFallbackId(){return getRoleId('fallback');}
 function setFallbackId(id){return setRoleId('fallback',id);}
 async function requestForRole(role,id,body,onProgress){const p=profileForRole(role);if(!p)throw new Error('请先配置自定义模型接口');return request(id,body,onProgress,p);}
 async function quickComplete(messages,profile=profileForRole('fast')){
  if(!profile||profile.kind==='openai-account')return null;
  const isDeepSeek=/deepseek\.com/i.test(profile.endpoint||'');
  const titleModel=(isDeepSeek&&/reasoner|flash|r1/i.test(profile.model||''))?'deepseek-chat':profile.model;
  const tryModels=titleModel!==profile.model?[titleModel,profile.model]:[profile.model];
  for(const m of tryModels){
   const id='title-'+randomUUID();
   const payload={model:m,messages,stream:true,max_tokens:128,temperature:0.3,...(isDeepSeek?{thinking:{type:'disabled'}}:{})};
   try{
    const result=await start(id,profile,payload,null,'chat',true);
    const txt=String(result?.choices?.[0]?.message?.content||'').trim();
    if(txt)return txt;
   }catch{}
  }
  return null;
 }
 return {snapshot,current,upsert,select,remove,request,requestForRole,models,catalog,discover,event,cancel,search,quickComplete,hasDeepSeekSearch:()=>hasSearchApi(),hasSearchApi,searchProviderLabel,getSearchConfig,setSearchConfig,getFallbackId,setFallbackId,getRoleId,setRoleId,profileForRole,cancelModels(){for(const [id,p]of pending)if(p.operation==='models'&&!p.background)cancel(id);},profile:id=>{const p=profiles.find(p=>p.id===id);return p?{...p}:null;}};
}
