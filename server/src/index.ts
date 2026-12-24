import 'dotenv/config';
import { timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import pino from 'pino';
import { pinoHttp } from 'pino-http';
import { z } from 'zod';
import { languages } from './languages.js';
import { checkRunnerSetup, execute, RunnerError, type RunnerHealth } from './runner.js';

const log=pino({level:process.env.LOG_LEVEL||'info'}); const app=express();
const origins=[...new Set([
  'https://client-five-flax-11.vercel.app',
  'http://localhost:5173',
  ...(process.env.ALLOWED_ORIGINS||'').split(',').map(s=>s.trim()).filter(Boolean),
])];

//app.use(express.json({limit:'170kb'}));
app.disable('x-powered-by'); 
if(process.env.TRUST_PROXY){
  const trust=process.env.TRUST_PROXY;
  app.set('trust proxy',/^\d+$/.test(trust)?Number(trust):trust);
} 
app.use(helmet()); 
const corsOptions:cors.CorsOptions={origin(origin,cb){if(!origin||origins.includes(origin))return cb(null,true);
  cb(new Error('Origin not allowed'));},
  methods:['GET','POST','OPTIONS'],
  allowedHeaders:['Content-Type','X-Access-Key','X-API-Key'],
  optionsSuccessStatus:204};
app.use(cors(corsOptions));
  app.use(express.json({limit:'200kb'})); 
  app.use(pinoHttp({logger:log}));
app.use('/api/',rateLimit({windowMs:Number(process.env.RATE_LIMIT_WINDOW_MS)||60_000,limit:Number(process.env.RATE_LIMIT_MAX)||20,standardHeaders:true,legacyHeaders:false}));
let runnerHealth:RunnerHealth={
  mode:'invalid',
  status:'degraded',
  message:'Runner self-check has not completed.',
};
const healthHandler=(_req:express.Request,res:express.Response)=>res
  .status(runnerHealth.status==='ok'?200:503)
  .json({
    status:runnerHealth.status==='ok'?'ok':'degraded',
    runner:{mode:runnerHealth.mode,status:runnerHealth.status,message:runnerHealth.message,missing:runnerHealth.missing},
  });
app.get('/health',healthHandler);
app.get('/live',(_req,res)=>res.status(200).json({status:'ok'}));
app.get('/api/v1/health',healthHandler);
app.get('/api/v1/languages',(_req,res)=>res.json(Object.values(languages).map(({id,name,version,monaco,extension})=>({id,name,version,monaco,extension}))));



const schema=z.object({
  language:z.string(),
  code:z.string().min(1).max(100*1024),
  stdin:z.string().max(64*1024).default(''),
  files:z.array(z.object({
    filename:z.string().regex(/^(?!\.{1,2}$)[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/),
    code:z.string().max(100*1024)
  }).strict()).max(8).default([])
}).strict();

const MAX_JSON_BYTES=200*1024;
app.use((req,res,next)=>{
  const length=Number(req.header('content-length'));
  if(Number.isFinite(length)&&length>MAX_JSON_BYTES)return res.status(413).json({error:'Request body is too large.'});
  next();
});


const concurrency=Math.max( 1,
  Number(process.env.RUN_CONCURRENCY)||4),
queueMax=Math.max(0,
  Number(process.env.RUN_QUEUE_MAX)||20); 
let active=0;
const queue:Array<()=>void>=[];


function slot():Promise<()=>void>{
  return new Promise((resolve,reject)=>{const grant=()=>{active++;
    resolve(()=>{active--;
      queue.shift()?.();
    });};
    if(active<concurrency)grant();
    else if(queue.length<queueMax)queue.push(grant);
    else reject(new Error('Execution queue is full. Try again shortly.'));
   })
 ;}
app.post('/api/v1/execute',async(req,res)=>{
  const expectedKey=process.env.ACCESS_KEY;
  if(expectedKey){
    const supplied=Buffer.from(req.header('x-access-key')||req.header('x-api-key')||'');
    const expected=Buffer.from(expectedKey);
    if(supplied.length!==expected.length||!timingSafeEqual(supplied,expected))return res.status(401).json({error:'An access key is required.'});
  }
  const parsed=schema.safeParse(req.body);
  if(!parsed.success)return res.status(400).json({
    error:'Invalid request. Provide language, code (up to 100 KB), and optional stdin.'
  });

  const sourceBytes=Buffer.byteLength(parsed.data.code,'utf8')+parsed.data.files.reduce((n,f)=>n+Buffer.byteLength(f.code,'utf8'),0);
  if(sourceBytes>100*1024||Buffer.byteLength(parsed.data.stdin,'utf8')>64*1024)return res.status(413).json({error:'All source files are limited to 100 KB combined and stdin to 64 KB.'});
  const cfg=languages[parsed.data.language];if(!cfg)return res.status(400).json({error:'Unsupported language.'});
  if(parsed.data.files.some(f=>f.filename===cfg.filename)||new Set(parsed.data.files.map(f=>f.filename)).size!==parsed.data.files.length)return res.status(400).json({error:'Extra source filenames must be unique and different from the main file.'});
  if(parsed.data.files.length&& !['java','c','cpp'].includes(cfg.id))return res.status(400).json({error:'Multiple files are currently supported for Java, C and C++.'});
  let release:(()=>void)|undefined;
  const controller=new AbortController();
  req.on('aborted',()=>controller.abort());
  res.on('close',()=>{if(!res.writableEnded)controller.abort();});
  try {release=await slot();
    if(!controller.signal.aborted){
      const result=await execute(
        cfg,
        parsed.data.code,
        parsed.data.stdin,
        controller.signal,
        parsed.data.files
      );
      if(!res.destroyed)res.json(result);
    }}
  catch(error){log.error({err:error,language:cfg.id},'execution failed');
  if(!res.headersSent){
    if(error instanceof Error&&error.message.startsWith('Execution queue')){
      res.status(429).json({status:'queue_full',message:error.message});
    }else{
      const message=error instanceof RunnerError?error.message:'Execution failed unexpectedly. Check the server logs.';
      res.status(500).json({status:'internal_error',message});
    }
  }}
  finally{release?.();}
});
app.use('/api',(req,res)=>res.status(404).json({error:`Unknown API route: ${req.method} ${req.path}`}));
const clientDist=join(__dirname,'../../client/dist');
if(existsSync(clientDist)){
  app.use(express.static(clientDist,{index:false}));
  app.get('*',(req,res,next)=>{
    if(req.path.startsWith('/api/'))return next();
    res.sendFile(join(clientDist,'index.html'),error=>{if(error)next(error);});
  });
}
app.use((err:unknown,_req:express.Request,res:express.Response,
  _next:express.NextFunction)=>{log.warn({err},'request rejected');
  const status=err&&typeof err==='object'&&'status'in err?Number((err as {status:number}).status):403;
  res.status(status===400||status===413?status:403).json({error:status===413?'Request body is too large.':status===400?'Request body must be valid JSON.':'Request origin is not allowed.'});
  });
const port=Number(process.env.PORT)||5001;
let server:ReturnType<typeof app.listen>|undefined;

async function startServer(){
  try{
    runnerHealth=await checkRunnerSetup();
    const report={mode:runnerHealth.mode,status:runnerHealth.status,message:runnerHealth.message,missing:runnerHealth.missing};
    if(runnerHealth.status==='ok')log.info(report,'runner startup self-check passed');
    else log.warn({runner:report,err:runnerHealth.diagnostic},'runner startup self-check failed');
  }catch(error){
    runnerHealth={
      mode:process.env.EXEC_MODE==='local'?'local':'docker',
      status:'degraded',
      message:'Runner startup self-check failed. Check the server logs.',
    };
    log.error({err:error},'runner startup self-check failed');
  }
  const listeningServer=app.listen(port,'0.0.0.0',()=>{
  log.info({port,mode:process.env.EXEC_MODE||'docker'},'DevVerse server listening');
  });
  listeningServer.on('error',(error:NodeJS.ErrnoException)=>{
    if(error.code==='EADDRINUSE'){
      console.error(`Port ${port} is already in use. Run \`lsof -i :${port}\` to see what is using it, or set PORT=another.`);
    }else{
      console.error('DevVerse server failed to start:',error.message);
    }
    process.exit(1);
  });
  server=listeningServer;
}
void startServer().catch(error=>{
  console.error(error instanceof Error?error.message:'DevVerse server failed to start.');
  process.exit(1);
});

async function shutdown(signal:string){
log.info({signal},'shutting down');
server?.close(()=>process.exit(0));
setTimeout(()=>process.exit(1),10_000).unref();
}
process.on('SIGTERM',()=>void shutdown('SIGTERM'));
process.on('SIGINT',()=>void shutdown('SIGINT'));
