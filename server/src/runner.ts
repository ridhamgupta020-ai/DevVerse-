import Docker from 'dockerode';
import { Readable } from 'node:stream';
import type { LanguageConfig } from './languages.js';

const docker = new Docker({ 
  socketPath: process.env.DOCKER_SOCKET || '/var/run/docker.sock' 
});
const LIMIT = 64 * 1024;
type Status = 'success'|'compile_error'|'runtime_error'|'timeout'|'memory_limit';
type Result = { stdout:string; 
  stderr:string; 
  exitCode:number|null; 
  timeMs:number; 
  status:Status;
};
function tarFiles(files:Array<{name:string;content:Buffer}>):Buffer {

  const entries:Buffer[]=[];

  for(const {name,content} of files){
  const header=Buffer.alloc(512);
  Buffer.from(name).copy(header,0);
  header.write('0000644\0',100);
  header.write('0000000\0',108);
  header.write('0000000\0',116);
  header.write(content.length.toString(8).padStart(11,'0')+'\0',124);
  header.write('00000000000\0',136);
  header[156]=48;header.write('ustar\0',257);header.write('00',263);
  header.fill(32,148,156);
  let checksum=0;
  for(const byte of header)checksum+=byte;
  header.write(checksum.toString(8).padStart(6,'0')+'\0 ',148);
  const body=Buffer.alloc(Math.ceil(content.length/512)*512);
  content.copy(body);entries.push(header,body);
 }
  return Buffer.concat([...entries,Buffer.alloc(1024)]);
}
async function output(stream:NodeJS.ReadableStream):Promise<{
  stdout:string;
  stderr:string;
}> {
  return new Promise((resolve,reject)=>{ let out=Buffer.alloc(0),err=Buffer.alloc(0),outTruncated=false,errTruncated=false;
    const sink=(which:'out'|'err')=>({write:(chunk:Buffer)=>{const prev=which==='out'?out:err,remaining=LIMIT-32-prev.length;
      if(chunk.length>remaining){if(which==='out')outTruncated=true;else errTruncated=true;
      }
    const next=Buffer.concat([prev,chunk.subarray(0,Math.max(0,remaining))]);
    if(which==='out')out=next;else err=next;}
  });
    docker.modem.demuxStream(stream as NodeJS.ReadableStream,sink('out') as NodeJS.WritableStream,sink('err') as NodeJS.WritableStream);
    stream.on('end',()=>resolve({stdout:out.toString('utf8')+(outTruncated?'\n… truncated …':''),
    stderr:err.toString('utf8')+(errTruncated?'\n… truncated …':'')}));stream.on('error',reject);
  });
}
async function exec(container:Docker.Container, cmd:string[], stdin:string, timeoutMs:number) {
  const ex=await container.exec({
    Cmd:cmd,WorkingDir:'/workspace',
    User:'10001:10001',
    AttachStdin:true,
    AttachStdout:true,
    AttachStderr:true,
    Tty:false
  });
  const stream=await ex.start({hijack:true,stdin:true});
  if(stdin) stream.write(Buffer.from(stdin)); stream.end();

  const outputPromise=output(stream); 
  let timedOut=false;
  const timer=setTimeout(()=>{t
    imedOut=true;
    void container.kill().catch(()=>undefined);
  },timeoutMs);

  const finished=await ex.inspect();

  // Docker exec start returns before process completion; inspect is polled until Docker reports it stopped.
  let state=finished; 
  while(state.Running && !timedOut){
    await new Promise(r=>setTimeout(r,15));
    state=await ex.inspect();
  }
  clearTimeout(timer); 
  const text=await outputPromise;
  return {code:state.ExitCode??(timedOut?137:null),
    ...text,
    timeout:timedOut};
}
export async function execute(cfg:LanguageConfig, code:string, stdin:string, signal?:AbortSignal, extraFiles:Array<{filename:string;code:string}> = []):Promise<Result> {
  const started=Date.now();
  const container=await docker.createContainer({
    Image:cfg.image,Cmd:['sleep','3600'],
    WorkingDir:'/workspace',User:'10001:10001',
    AttachStdout:false,
    AttachStderr:false,
    NetworkDisabled:true,
    ReadonlyRootfs:true,
    Memory:128*1024*1024,
    MemorySwap:128*1024*1024,
    NanoCpus:500_000_000,
    PidsLimit:64,
    CapDrop:['ALL'],
    SecurityOpt:['no-new-privileges:true'],
    Tmpfs:{'/tmp':'rw,nosuid,size=16m,mode=1777'},

    HostConfig:{
      NetworkMode:'none',
      ReadonlyRootfs:true,
      Memory:128*1024*1024,
      MemorySwap:128*1024*1024,
      NanoCpus:500_000_000,
      PidsLimit:64,
      CapDrop:['ALL'],
      SecurityOpt:['no-new-privileges:true'],
      Tmpfs:{'/tmp':'rw,nosuid,size=16m,mode=1777'},
      AutoRemove:false},
      Labels:{'devverse.managed':'true'}
    });
  let abort:(()=>void)|undefined;
  try {
    await container.start(); 
    await container.putArchive(Readable.from(tarFiles([{
      name:cfg.filename,
      content:Buffer.from(code)},
      ...extraFiles.map(f=>({
        name:f.filename,
        content:Buffer.
        from(f.code)
      }))])),
      {path:'/workspace'
      });
    abort=()=>{void container.kill().catch(()=>undefined);};signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
    await exec(container,['mkdir','-p','/tmp/build','/tmp/gocache','/tmp/cargo'],'',1_000);
    if(cfg.compile){
      const c=await exec(container,cfg.compile,'',10_000);
      if(c.timeout)return {
        stdout:c.stdout,
        stderr:c.stderr,
        exitCode:c.code,
        timeMs:Date.now()-started,
        status:'timeout'
      };
      if(c.code===137)return {stdout:c.stdout,
        stderr:c.stderr,
        exitCode:c.code,
        timeMs:Date.now()-started,
        status:'memory_limit'
      };
      if(c.code!==0)return {
        stdout:c.stdout,stderr:c.stderr,
        exitCode:c.code,timeMs:Date.now()-started,
        status:'compile_error'};
      }
    const r=await exec(container,cfg.run,stdin,5_000);
    const inspect=await container.inspect().catch(()=>null);
    return {
      stdout:r.stdout,stderr:r.stderr,
      exitCode:r.code,
      timeMs:Date.now()-started,
      status:r.timeout?'timeout':inspect?.State?.OOMKilled||r.code===137?'memory_limit':r.code===0?'success':'runtime_error'
    };
  } finally {
    if(abort)signal?.removeEventListener('abort',abort);
    await container.kill().catch(()=>undefined);
    await container.remove({force:true}).catch(()=>undefined);
  }
}
