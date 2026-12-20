// Capability data comes from the selected model's catalog or explicit user setup,
// with standard effort levels available for reasoning-capable models.
const effortId=value=>typeof value==='string'&&/^[a-z][a-z0-9_-]{0,39}$/i.test(value)?value:null;
export const DEFAULT_EFFORTS=[
 {id:'none',label:'关闭'},
 {id:'low',label:'低'},
 {id:'medium',label:'中'},
 {id:'high',label:'高'},
];
export function normalizeEfforts(values){const seen=new Set();return (Array.isArray(values)?values:[]).slice(0,20).flatMap(item=>{const id=effortId(typeof item==='string'?item:item?.effort??item?.value??item?.id);if(!id||seen.has(id))return [];seen.add(id);return [{id,label:typeof item==='object'?String(item.description||item.label||id).slice(0,160):id}];});}
export function normalizeModel(model){
 const id=String(model?.slug||model?.id||'').slice(0,160);if(!id)return null;
 const raw=model.supported_reasoning_levels??model.supported_reasoning_efforts??model.reasoning_efforts??model.capabilities?.reasoning_efforts??model.reasoning?.levels;
 const levels=normalizeEfforts(raw??model.levels),defaultEffort=effortId(model.default_reasoning_level??model.default_reasoning_effort??model.reasoning?.default??model.defaultEffort);
 const context=Number(model.context_window??model.context_length??model.contextWindow);
 return {id,name:String(model.display_name||model.name||id).slice(0,160),levels,source:levels.length?'catalog':'unknown',...(defaultEffort&&levels.some(l=>l.id===defaultEffort)?{defaultEffort}:{}),...(Number.isInteger(context)&&context>=8192&&context<=2000000?{contextWindow:context}:{})};
}
export function normalizeCatalog(value){return (Array.isArray(value)?value:[]).slice(0,300).map(normalizeModel).filter(Boolean);}
export function modelCapabilities(profile){
 const manual=profile?.reasoningConfig;
 if(manual&&manual.model===profile?.model&&manual.source==='manual'){const levels=normalizeEfforts(manual.levels);if(levels.length)return {id:profile.model,levels,source:'manual'};}
 const fromCat=normalizeCatalog(profile?.modelCapabilities).find(m=>m.id===profile.model);
 if(fromCat?.levels?.length)return fromCat;
 if(profile&&(profile.reasoning||/reasoner|thinking|r1|v4|o1|o3|o4|claude|gemini|k2\.5|qwq/i.test(profile.model||''))){
  return {id:profile.model,levels:DEFAULT_EFFORTS,source:'default'};
 }
 return fromCat||{id:profile?.model,levels:DEFAULT_EFFORTS,source:'default'};
}
export const reasoningKey=profile=>profile?profile.id+':'+profile.model:'web';
export function selectedEffort(profile,settings){
 const byModel=settings?.reasoningByModel?.[reasoningKey(profile)];
 if(byModel&&modelCapabilities(profile).levels.some(l=>l.id===byModel))return byModel;
 const quick=settings?.reasoningEffort;
 if(quick&&quick!=='auto'){
  if(quick==='none'||quick==='off')return 'none';
  if(modelCapabilities(profile).levels.some(l=>l.id===quick))return quick;
 }
 if(settings?.thinking)return 'high';
 return '';
}
export function requestEffort(profile,value){
 if(typeof value!=='string'||!value||value==='auto'||value==='off')return undefined;
 if(value==='none')return undefined;
 return modelCapabilities(profile).levels.some(l=>l.id===value)?value:undefined;
}
export function reasoningFields(connection,settings){
 const quick=settings?.reasoningEffort;
 if(!connection?.provider&&connection?.source!=='api'&&connection?.source!=='openai_account'){
  if(quick==='none'||quick==='off')return {reasoning_effort:'off'};
  if(quick&&quick!=='auto')return {reasoning_effort:quick};
  return {reasoning_effort:settings?.thinking?'high':'off'};
 }
 const value=selectedEffort(connection.provider,settings);
 if(!value||value==='none'||value==='off')return {};
 return {reasoning_effort:value};
}
