import { loadPyodide } from 'pyodide';
type Request={id:number;language:'javascript'|'python';code:string;stdin:string};
self.onmessage=async(event:MessageEvent<Request>)=>{const{ id,language,code,stdin}=event.data;let out='',err='';try{
 if(language==='javascript'){
   const source=`const deny=()=>{throw Error('Network access is disabled in the browser runner.')};for(const k of ['fetch','XMLHttpRequest','WebSocket','EventSource','importScripts','Worker','SharedWorker','WebTransport'])try{Object.defineProperty(self,k,{value:deny,configurable:false})}catch{};const lines=[];console={log:(...a)=>lines.push(a.join(' ')),info:(...a)=>lines.push(a.join(' ')),warn:(...a)=>lines.push(a.join(' ')),error:(...a)=>lines.push(a.join(' '))};try{${code}\npostMessage({stdout:lines.join('\\n'),stderr:'',exitCode:0,status:'success'})}catch(e){postMessage({stdout:lines.join('\\n'),stderr:String(e),exitCode:1,status:'runtime_error'})}`;
   const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));const child=new Worker(url);try{const result=await new Promise<{stdout:string;stderr:string;exitCode:number;status:string}>((resolve,reject)=>{child.onmessage=e=>resolve(e.data);child.onerror=e=>reject(new Error(e.message));});out=result.stdout;self.postMessage({id,...result});URL.revokeObjectURL(url);return;}finally{child.terminate();URL.revokeObjectURL(url);}
 }else{
   const py=await loadPyodide({indexURL:'/pyodide/',stdout:(s:string)=>{out+=s+'\n';},stderr:(s:string)=>{err+=s+'\n';}});py.setStdin({stdin:()=>stdin});await py.runPythonAsync(code);
 }
 self.postMessage({id,stdout:out,stderr:err,exitCode:0,status:'success'});
}catch(e){self.postMessage({id,stdout:out,stderr:(err?err+'\n':'')+(e instanceof Error?e.message:String(e)),exitCode:1,status:'runtime_error'});}};
