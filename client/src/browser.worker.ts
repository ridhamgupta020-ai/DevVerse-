import { loadPyodide } from 'pyodide';
type Request={id:number;language:'javascript'|'python';code:string;stdin:string};
self.onmessage=async(event:MessageEvent<Request>)=>{const{ id,language,code,stdin}=event.data;let out='',err='';try{
 if(language==='javascript'){
   const prefix="const deny=()=>{throw Error('Network access is disabled in the browser runner.')};for(const k of ['fetch','XMLHttpRequest','WebSocket','EventSource','importScripts','Worker','SharedWorker','WebTransport'])try{Object.defineProperty(self,k,{value:deny,configurable:false})}catch{};const lines=[];let outputSize=0;const log=(...a)=>{if(outputSize>=65536)return;const text=a.map(String).join(' ');lines.push(text.slice(0,65536-outputSize));outputSize+=text.length};console={log,info:log,warn:log,error:log};try{";
   const suffix="\npostMessage({stdout:lines.join('\\n'),stderr:'',exitCode:0,status:'success'})}catch(e){postMessage({stdout:lines.join('\\n'),stderr:String(e),exitCode:1,status:'runtime_error'})}";
   const source=prefix+code+suffix;
   const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));const child=new Worker(url);try{const result=await new Promise<{stdout:string;stderr:string;exitCode:number;status:string}>((resolve,reject)=>{child.onmessage=e=>resolve(e.data);child.onerror=e=>reject(new Error(e.message));});out=result.stdout;self.postMessage({id,...result});URL.revokeObjectURL(url);return;}finally{child.terminate();URL.revokeObjectURL(url);}
 }else{
   const py=await loadPyodide({indexURL:'/pyodide/',stdout:(s:string)=>{out=(out+s+'\n').slice(0,64*1024);},stderr:(s:string)=>{err=(err+s+'\n').slice(0,64*1024);}});
   const deny=()=>{throw new Error('Network access is disabled in the browser runner.');};for(const key of ['fetch','XMLHttpRequest','WebSocket','EventSource','WebTransport'])try{Object.defineProperty(self,key,{value:deny,configurable:false});}catch{}
   const inputLines=stdin.split(/\r?\n/);let inputIndex=0;py.setStdin({stdin:()=>inputIndex<inputLines.length?inputLines[inputIndex++]:null});await py.runPythonAsync(code);
 }
 self.postMessage({id,stdout:out,stderr:err,exitCode:0,status:'success'});
}catch(e){self.postMessage({id,stdout:out,stderr:(err?err+'\n':'')+(e instanceof Error?e.message:String(e)),exitCode:1,status:'runtime_error'});}};
