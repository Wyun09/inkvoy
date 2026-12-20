import { highlightCode } from './ui/syntax.js';
self.onmessage=event=>{const {id,operation,value}=event.data;try{const result=operation==='stringify'?JSON.stringify(value):operation==='highlight'?highlightCode(value.text,value.language):null;self.postMessage({id,ok:true,result});}catch(error){self.postMessage({id,ok:false,error:String(error.message||error)});}};
