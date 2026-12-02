import Docker from 'dockerode';
import { Readable } from 'node:stream';
import { spawn } from 'node:child_process';
import { constants, existsSync, accessSync } from 'node:fs';
import { mkdtemp, mkdir, rm, writeFile, chmod } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { languages, type LanguageConfig } from './languages.js';

const dockerSocket = [
  process.env.DOCKER_SOCKET,
  '/var/run/docker.sock',
  join(homedir(), '.docker/run/docker.sock'),
].find((socket): socket is string => Boolean(socket && existsSync(socket)))
  || process.env.DOCKER_SOCKET
  || '/var/run/docker.sock';
const docker = new Docker({ socketPath: dockerSocket });

export type RunnerHealth = {
  mode: 'docker'|'local'|'invalid';
  status: 'ok'|'degraded';
  message: string;
  missing?: string[];
  diagnostic?: unknown;
};

export class RunnerError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'RunnerError';
  }
}

const LOCAL_PATH = ['/usr/local/bin','/usr/bin','/bin'];

function executableExists(command: string): boolean {
  const candidates = command.startsWith('/')
    ? [command]
    : LOCAL_PATH.map(directory => join(directory, command));
  return candidates.some(candidate => {
    try {
      accessSync(candidate, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

async function checkDockerSetup(): Promise<RunnerHealth> {
  try {
    await docker.ping();
  } catch (error) {
    return {
      mode: 'docker',
      status: 'degraded',
      message: `Docker is not reachable at ${dockerSocket}. Start Docker Desktop or set DOCKER_SOCKET to its socket path.`,
      diagnostic: error,
    };
  }

  try {
    const imageTags = new Set((await docker.listImages()).flatMap(image => image.RepoTags ?? []));
    const missingImages = [...new Set(Object.values(languages).map(language => language.image))]
      .filter(image => !imageTags.has(image));
    if (missingImages.length) {
      return {
        mode: 'docker',
        status: 'degraded',
        message: `Runner images are missing: ${missingImages.join(', ')}. Build them from the repo root with: bash deploy/build-runners.sh`,
        missing: missingImages,
      };
    }
    return { mode: 'docker', status: 'ok', message: 'Docker is reachable and all runner images are present.' };
  } catch (error) {
    return {
      mode: 'docker',
      status: 'degraded',
      message: 'Docker is reachable, but runner images could not be listed.',
      diagnostic: error,
    };
  }
}

async function checkLocalSetup(): Promise<RunnerHealth> {
  const configuredCommands = Object.values(languages).flatMap(language => [
    language.compile?.[0],
    language.run[0],
  ]).filter((command): command is string => Boolean(command && !command.startsWith('/')));
  const requiredCommands = [...new Set([
    ...configuredCommands,
    '/usr/bin/sudo',
    '/usr/bin/prlimit',
    '/usr/bin/pkill',
    '/usr/bin/env',
  ])];
  const missing = requiredCommands.filter(command => !executableExists(command));
  return missing.length
    ? {
        mode: 'local',
        status: 'degraded',
        message: `EXEC_MODE=local is missing required compiler/runtime tools: ${missing.join(', ')}. Install them or use EXEC_MODE=docker.`,
        missing,
      }
    : { mode: 'local', status: 'ok', message: 'All local compiler, runtime, and process-limit tools are present.' };
}

export async function checkRunnerSetup(): Promise<RunnerHealth> {
  const mode = process.env.EXEC_MODE || 'docker';
  if (mode === 'docker') return checkDockerSetup();
  if (mode === 'local') return checkLocalSetup();
  return { mode: 'invalid', status: 'degraded', message: 'EXEC_MODE must be either "docker" or "local".' };
}

const LIMIT = 64 * 1024;
const TRUNCATION_MARKER = '\n… output truncated at 64 KB …';
const OUTPUT_PAYLOAD_LIMIT = LIMIT - Buffer.byteLength(TRUNCATION_MARKER);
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
  return new Promise((resolve,reject)=>{ let out=Buffer.alloc(0),err=Buffer.alloc(0),truncated=false;
    const sink=(which:'out'|'err')=>({write:(chunk:Buffer)=>{const prev=which==='out'?out:err;
      const sharedRemaining=OUTPUT_PAYLOAD_LIMIT-out.length-err.length;
      if(chunk.length>sharedRemaining)truncated=true;
      const next=Buffer.concat([prev,chunk.subarray(0,Math.max(0,sharedRemaining))]);
    if(which==='out')out=next;else err=next;}
  });
    docker.modem.demuxStream(stream as NodeJS.ReadableStream,sink('out') as NodeJS.WritableStream,sink('err') as NodeJS.WritableStream);
    stream.on('end',()=>resolve({stdout:out.toString('utf8'),
    stderr:err.toString('utf8')+(truncated?TRUNCATION_MARKER:'')}));stream.on('error',reject);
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
  const timer=setTimeout(()=>{
    timedOut=true;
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
async function executeDocker(cfg:LanguageConfig, code:string, stdin:string, signal?:AbortSignal, extraFiles:Array<{filename:string;code:string}> = []):Promise<Result> {
  const started=Date.now();
  const container=await docker.createContainer({
    Image:cfg.image,Cmd:['sleep','3600'],
    WorkingDir:'/workspace',User:'10001:10001',
    AttachStdout:false,
    AttachStderr:false,
    NetworkDisabled:true,
    HostConfig:{
      NetworkMode:'none',
      ReadonlyRootfs:true,
      Memory:128*1024*1024,
      MemorySwap:128*1024*1024,
      NanoCpus:500_000_000,
      PidsLimit:64,
      CapDrop:['ALL'],
      SecurityOpt:['no-new-privileges:true'],
      Tmpfs:{'/tmp':'rw,nosuid,nodev,size=16m,mode=1777','/workspace':'rw,nosuid,nodev,size=16m,mode=1777'},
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

type LocalCommandResult = {code:number|null; signal:NodeJS.Signals|null; stdout:string; stderr:string; timedOut:boolean; aborted:boolean};

function runLocalCommand(command:string[], cwd:string, stdin:string, timeoutMs:number, runDir:string, signal?:AbortSignal):Promise<LocalCommandResult> {
  const usesLargeVirtualMappings=['node','tsc','java','javac'].includes(command[0]);
  const addressLimit=usesLargeVirtualMappings?8*1024*1024*1024:256*1024*1024;
  const environment = [
    'PATH=/usr/local/bin:/usr/bin:/bin',
    `HOME=${join(runDir,'home')}`,
    `TMPDIR=${join(runDir,'tmp')}`,
    `GOCACHE=${join(runDir,'gocache')}`,
    `GOPATH=${join(runDir,'gopath')}`,
    `CARGO_HOME=${join(runDir,'cargo')}`,
    'LANG=C.UTF-8',
    ...(command[0]==='node'||command[0]==='tsc'?['NODE_OPTIONS=--max-old-space-size=128 --max-semi-space-size=4 --jitless']:[]),
    ...(command[0]==='java'||command[0]==='javac'?['JAVA_TOOL_OPTIONS=-Xmx128m -XX:MaxMetaspaceSize=96m -XX:ReservedCodeCacheSize=32m']:[]),
  ];
  const args = [
    '-n','-u','runner','--','/usr/bin/prlimit',
    '--cpu=10:10',`--as=${addressLimit}:${addressLimit}`,'--fsize=10485760:10485760',
    '--nproc=64:64','--nofile=64:64','--','/usr/bin/env','-i',...environment,
    ...command,
  ];

  return new Promise((resolvePromise,reject)=>{
    let stdout=Buffer.alloc(0),stderr=Buffer.alloc(0),timedOut=false,aborted=false,settled=false;
    const child=spawn('/usr/bin/sudo',args,{cwd,detached:true,stdio:['pipe','pipe','pipe'],env:{PATH:'/usr/bin:/bin'}});
    const killGroup=(signalName:'TERM'|'KILL')=>{if(child.pid)spawn('/usr/bin/sudo',['-n','-u','runner','--','/usr/bin/pkill',`-${signalName}`,'-g',String(child.pid)],{stdio:'ignore',env:{PATH:'/usr/bin:/bin'}});};
    const timer=setTimeout(()=>{timedOut=true;killGroup('TERM');setTimeout(()=>killGroup('KILL'),200).unref();},timeoutMs);
    const onAbort=()=>{aborted=true;killGroup('TERM');setTimeout(()=>killGroup('KILL'),200).unref();};
    signal?.addEventListener('abort',onAbort,{once:true});
    if(signal?.aborted)onAbort();
    const capture=(which:'stdout'|'stderr')=>(chunk:Buffer)=>{
      const current=which==='stdout'?stdout:stderr;
      const room=Math.max(0,OUTPUT_PAYLOAD_LIMIT-stdout.length-stderr.length);
      const kept=Buffer.concat([current,chunk.subarray(0,room)]);
      if(which==='stdout')stdout=kept;else stderr=kept;
    };
    child.stdout.on('data',capture('stdout'));
    child.stderr.on('data',capture('stderr'));
    child.on('error',error=>{if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',onAbort);reject(error);});
    child.on('close',(code,exitSignal)=>{
      if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',onAbort);
      const clipped=stdout.length+stderr.length>=OUTPUT_PAYLOAD_LIMIT;
      resolvePromise({code,signal:exitSignal,stdout:stdout.toString('utf8'),stderr:stderr.toString('utf8')+(clipped?TRUNCATION_MARKER:''),timedOut,aborted});
    });
    child.stdin.end(stdin);
  });
}

async function executeLocal(cfg:LanguageConfig, code:string, stdin:string, signal?:AbortSignal, extraFiles:Array<{filename:string;code:string}> = []):Promise<Result> {
  const started=Date.now();
  const tempRoot=process.env.DEVVERSE_TEMP_DIR||tmpdir();
  const runDir=await mkdtemp(join(tempRoot,'devverse-run-'));
  const workspace=join(runDir,'workspace'),buildDir=join(runDir,'build');
  try {
    await chmod(runDir,0o2770);
    await Promise.all([workspace,buildDir,join(runDir,'tmp'),join(runDir,'home'),join(runDir,'gocache'),join(runDir,'gopath'),join(runDir,'cargo')].map(path=>mkdir(path,{mode:0o2770,recursive:true})));
    await writeFile(join(workspace,cfg.filename),code,{mode:0o660});
    await Promise.all(extraFiles.map(file=>writeFile(join(workspace,file.filename),file.code,{mode:0o660})));
    const expand=(args:string[]|undefined)=>args?.map(arg=>arg.replaceAll('/workspace',workspace).replaceAll('/tmp/build',buildDir));

    if(cfg.compile){
      const compiled=await runLocalCommand(expand(cfg.compile)!,runDir,'',10_000,runDir,signal);
      if(compiled.timedOut)return {stdout:compiled.stdout,stderr:compiled.stderr,exitCode:compiled.code,timeMs:Date.now()-started,status:'timeout'};
      if(compiled.aborted)return {stdout:compiled.stdout,stderr:compiled.stderr,exitCode:compiled.code,timeMs:Date.now()-started,status:'runtime_error'};
      if(compiled.code!==0)return {stdout:compiled.stdout,stderr:compiled.stderr,exitCode:compiled.code,timeMs:Date.now()-started,status:compiled.signal==='SIGKILL'||compiled.signal==='SIGSEGV'||/out of memory|cannot allocate memory|java heap space/i.test(compiled.stderr)?'memory_limit':'compile_error'};
    }

    const ran=await runLocalCommand(expand(cfg.run)!,runDir,stdin,5_000,runDir,signal);
    return {
      stdout:ran.stdout,stderr:ran.stderr,exitCode:ran.code,timeMs:Date.now()-started,
      status:ran.timedOut?'timeout':ran.aborted?'runtime_error':ran.signal==='SIGKILL'||ran.signal==='SIGSEGV'||/out of memory|cannot allocate memory|java heap space/i.test(ran.stderr)?'memory_limit':ran.code===0?'success':'runtime_error',
    };
  } finally {
    await rm(resolve(runDir),{recursive:true,force:true});
  }
}

function explainRunnerFailure(error: unknown, cfg: LanguageConfig, mode: string): RunnerError {
  if (error instanceof RunnerError) return error;
  const err = error instanceof Error
    ? error as NodeJS.ErrnoException & { statusCode?: number }
    : undefined;
  const detail = err?.message ?? String(error);

  if (mode === 'docker') {
    if (err?.code === 'ENOENT' || err?.code === 'ECONNREFUSED' || /docker\.sock|docker is not reachable/i.test(detail)) {
      return new RunnerError(`Docker is not reachable at ${dockerSocket}. Start Docker Desktop or set DOCKER_SOCKET to its socket path.`, { cause: error });
    }
    if (err?.statusCode === 404 || /no such image/i.test(detail)) {
      return new RunnerError(`Runner image ${cfg.image} not found. From the repo root, run: bash deploy/build-runners.sh`, { cause: error });
    }
    return new RunnerError(`Could not start runner image ${cfg.image}. Check Docker and run bash deploy/build-runners.sh if the image is missing.`, { cause: error });
  }

  if (mode === 'local' && err?.code === 'ENOENT') {
    return new RunnerError(`Local runner executable ${err.path ?? 'or compiler'} was not found. Install the required tools or use EXEC_MODE=docker.`, { cause: error });
  }
  if (mode === 'local') {
    return new RunnerError(`Local runner could not start for ${cfg.name}. Check its compiler/runtime and DEVVERSE_TEMP_DIR permissions.`, { cause: error });
  }
  return new RunnerError('EXEC_MODE must be either "docker" or "local".', { cause: error });
}

export async function execute(cfg:LanguageConfig, code:string, stdin:string, signal?:AbortSignal, extraFiles:Array<{filename:string;code:string}> = []):Promise<Result> {
  const mode = process.env.EXEC_MODE || 'docker';
  try {
    if (mode === 'local') return await executeLocal(cfg,code,stdin,signal,extraFiles);
    if (mode === 'docker') return await executeDocker(cfg,code,stdin,signal,extraFiles);
    throw new RunnerError('EXEC_MODE must be either "docker" or "local".');
  } catch (error) {
    throw explainRunnerFailure(error,cfg,mode);
  }
}
