/** @jsxRuntime classic */
import * as React from 'react';
import{useCallback,useEffect,useMemo,useRef,useState}from'react';
import Editor from'@monaco-editor/react';
import{Play,Square,Copy,Download,RotateCcw,Share2,Sun,Moon,Terminal,ChevronDown,Code2,LoaderCircle,Check,ExternalLink}from'lucide-react';
import{starters}from'./starters';
import{API_BASE_URL,API_CONFIG_ERROR}from'./config';


type Lang={
  id:string;
  name:string;
  version:string;
  monaco:string;
  extension:string
};
type Result={
  stdout:string;
  stderr:string;
  exitCode:number|null;
  timeMs:number;
  status:string
};


declare global {
  namespace JSX {
    interface IntrinsicElements {
      [elementName: string]: any;
    }
  }
}

const localLangs:Lang[]=[{
  id:'python',
  name:'Python',
  version:'3.13',
  monaco:'python',
  extension:'py'
},
{id:'javascript',
  name:'JavaScript',
  version:'Node LTS',
  monaco:'javascript',
  extension:'js'
}];
const fallback:Lang[]=[
  ...localLangs,
  ...[['java','Java','OpenJDK 21','java'],
  ['c','C','GCC 14','c'],
  ['cpp','C++','G++ 14','cpp'],
  ['go','Go','1.23','go'],
  ['rust','Rust','1.83','rust'],
  ['typescript','TypeScript','5.x / Node LTS','typescript'],
  ['php','PHP','8.4','php'],['ruby','Ruby','3.4','ruby'],
  ['bash','Bash','5.2','shell']
].map(([id,name,version,monaco])=>({
  id,
  name,
  version,
  monaco,
  extension:id==='cpp'?'cpp':id==='typescript'?'ts':id==='bash'?'sh':id}
))];

export default function App(){
  const[langs,setLangs]=useState(fallback),
  [language,setLanguage]=useState('javascript'),
  [code,setCode]=useState(starters.javascript),
  [files,setFiles]=useState<Array<{filename:string;
    code:string}>>([]),
    [activeFile,setActiveFile]=useState(''),
    [stdin,setStdin]=useState(''),
    [result,setResult]=useState<Result|null>(null),
    [tab,setTab]=useState<'output'|'errors'|'stdin'>('output'),
    [fontSize,setFontSize]=useState(14),
    [theme,setTheme]=useState<'vs-dark'|'light'>(()=>localStorage.getItem('devverse-theme')==='light'?'light':'vs-dark'),
    [busy,setBusy]=useState(false),
    [error,setError]=useState(''),
    [copied,setCopied]=useState(false),
    [mobilePane,setMobilePane]=useState<'editor'|'console'>('editor');

    const worker=useRef<Worker|null>(null),
    apiAbort=useRef<AbortController|null>(null),
    requestId=useRef(0),
    timeoutRef=useRef<ReturnType<typeof setTimeout>|null>(null),
    editorRef=useRef<any>(null);

 useEffect(()=>{if(!API_BASE_URL){setLangs(fallback);return;}fetch(`${API_BASE_URL}/languages`).then(r=>r.ok?r.json():Promise.reject()).then((l:Lang[])=>setLangs([...localLangs,...l.filter(x=>!localLangs.some(b=>b.id===x.id))])).catch(()=>setLangs(fallback));},[]);
 const hashApplied=useRef(false);
 useEffect(()=>{const saved=localStorage.getItem(`devverse-code-${language}`);
 let decoded='';
 if(!hashApplied.current){hashApplied.current=true;
  const hash=location.hash.slice(1);
  try{decoded=hash?decodeURIComponent(escape(atob(hash))):'';
  }catch{}
     }
  setCode(decoded||saved||starters[language]||'');
  try{setFiles(JSON.parse(localStorage.getItem(`devverse-files-${language}`)||'[]'));   
    }
  catch{setFiles([]);
  }const ext=fallback.find(l=>l.id===language)?.extension||'txt';
  setActiveFile(`main.${ext}`);setResult(null);setError(API_BASE_URL?'':API_CONFIG_ERROR);
},
[language]);
 useEffect(()=>{localStorage.setItem(`devverse-code-${language}`,code);
},[language,code]);
useEffect(()=>{localStorage.setItem(`devverse-files-${language}`,
  JSON.stringify(files));},[language,files]);
  useEffect(()=>{localStorage.setItem('devverse-theme',theme);
  },[theme]);
 const current=useMemo(()=>langs.find(l=>l.id===language)||fallback.find(l=>l.id===language)!,[langs,language]);
 const mainFilename=`main.${current.extension}`;
 const displayCode=activeFile===mainFilename?code:(files.find(f=>f.filename===activeFile)?.code||'');
 const finish=(r:Result)=>{
setResult(r);
 setBusy(false);if(timeoutRef.current)clearTimeout(timeoutRef.current);
};
 const stop=useCallback(()=>{if(worker.current){worker.current.terminate();
 worker.current=null;
 }
 apiAbort.current?.abort();
 apiAbort.current=null;
 if(timeoutRef.current)clearTimeout(timeoutRef.current);setBusy(false);
 finish({
  stdout:'',
  stderr:'Execution stopped.',
  exitCode:null,
  timeMs:0,
  status:'timeout'
 });
},[]);
 const runInBrowser=(runtimeLanguage:'javascript'|'python')=>{
   const begin=performance.now();
   const w=new Worker(new URL('./browser.worker.ts',import.meta.url),{type:'module'});
   worker.current=w;
   const id=++requestId.current;
   w.onmessage=e=>{if(e.data.id!==id)return;finish({...e.data,timeMs:Math.round(performance.now()-begin)});w.terminate();worker.current=null;};
   w.onerror=e=>{finish({stdout:'',stderr:e.message,exitCode:1,timeMs:Math.round(performance.now()-begin),status:'runtime_error'});w.terminate();worker.current=null;};
   w.postMessage({id,language:runtimeLanguage,code,stdin});
   timeoutRef.current=setTimeout(()=>{w.terminate();worker.current=null;finish({stdout:'',stderr:'Execution timed out after 5 seconds.',exitCode:null,timeMs:5000,status:'timeout'});},5000);
 };
 const run=useCallback(async()=>{
  if(busy)return;setBusy(true);
  setError('');
  setResult(null);
  setMobilePane('console');
  const begin=performance.now();
  if(language==='javascript'||language==='python'){runInBrowser(language);return;}
  if(!API_BASE_URL){setError(API_CONFIG_ERROR);finish({stdout:'',stderr:API_CONFIG_ERROR,exitCode:null,timeMs:0,status:'runtime_error'});return;}
   const controller=new AbortController();apiAbort.current=controller;
   let requestTimedOut=false;
   timeoutRef.current=setTimeout(()=>{requestTimedOut=true;controller.abort();},15_000);
   try{
    const response=await fetch(`${API_BASE_URL}/execute`,
      {
        method:'POST',
        headers:{
          'Content-Type':'application/json'
        },
        body:JSON.stringify({
          language,code,stdin,files
        }),
        signal:controller.signal
      });
      if(!response.ok){
        const body=await response.json().catch(()=>({}));
        throw Error(body.error||`The execution API returned HTTP ${response.status}${response.statusText?` (${response.statusText})`:''}.`);
      }
      const r=await response.json();
      finish(r);}catch(e){if(e instanceof DOMException&&e.name==='AbortError'&&!requestTimedOut)return;
        if(requestTimedOut){const message='The execution request timed out after 15 seconds. Try again or check the execution server.';setError(message);finish({stdout:'',stderr:message,exitCode:null,timeMs:15_000,status:'timeout'});return;}
        if(language==='javascript'){setError('The execution server is unreachable. Running JavaScript in the browser instead.');runInBrowser('javascript');return;}
        const message=e instanceof TypeError
          ?`Could not reach ${API_BASE_URL}. Check the API URL, that the server is running, and that its CORS allowlist includes https://dev-verse-opal.vercel.app.`
          :`Execution service error: ${e instanceof Error?e.message:'Unknown network error'}`;
        setError(message);
        finish({
          stdout:'',
          stderr:'',
          exitCode:null,
          timeMs:Math.round(performance.now()-begin),
          status:'runtime_error'
        });}
        finally{
          apiAbort.current=null;  
        }
 },
 [busy,language,code,stdin,files]);
 useEffect(()=>{
  const fn=(e:KeyboardEvent)=>{
    if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();
      void run();
    }};
    window.addEventListener('keydown',fn);
    return()=>window.removeEventListener('keydown',fn);
  },[run]);

 const setActiveCode=(value:string)=>{
  if(activeFile===mainFilename)setCode(value);
  else setFiles(prev=>prev.map(f=>f.filename===activeFile?{...f,code:value}:f));
};
 const addFile=()=>{if(!['java','c','cpp'].includes(language)||files.length>=8)return;
  const ext=language==='java'?'.java':'.h';
  const name=prompt(`New ${language==='java'?'Java class':'header'
  } 
  filename`,language==='java'?'Helper.java':'helpers.h');
  if(!name)return;
  if(!/^(?!\.{1,2}$)[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/.test(name)||!name.endsWith(ext)||name===mainFilename||files.some(f=>f.filename===name)){setError(`Use a unique filename ending in ${ext}.`);
  return;
}setFiles(prev=>[...prev,{
  filename:name,
  code:''
}]);
setActiveFile(name);
};
 const copy=async()=>{await navigator.clipboard.writeText(displayCode);
  setCopied(true);
  setTimeout(()=>setCopied(false),1500)
  ;};
  const download=()=>{const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([displayCode],
      {type:'text/plain'}
    ));
    a.download=activeFile||mainFilename;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const share=async()=>{location.hash=btoa(unescape(encodeURIComponent(code)));
    await navigator.clipboard.writeText(location.href);
  };
  const reset=()=>{
    if(activeFile===mainFilename)setCode(starters[language]||'');
    else setFiles(prev=>prev.map(f=>f.filename===activeFile?{...f,code:''}:f));
  };
 return <div className={
  `app ${theme==='light'?'light':''}`}>
    <header className="topbar">
      <div className="brand">
        <div className="brand-icon">
          <Code2 size={19}/>
          </div>
          <span>dev<span className="brand-accent">verse</span>
          </span>
          <span className="brand-tag">PLAYGROUND</span>
          </div>
          <div className="top-actions">
            <button className="icon-btn" title="Share code" onClick={()=>void share()}>
              <Share2 size={16}/>
              <span className="hide-mobile">Share</span>
              </button>
              <button className="icon-btn" title="Copy code" onClick={()=>void copy()}>
                {copied?<Check size={16}/>:<Copy size={16}/>}
                <span className="hide-mobile">{copied?'Copied':'Copy'}</span>
                </button>
                <button className="icon-btn" title="Download source" onClick={download}>
                  <Download size={16}/>
                  <span className="hide-mobile">Export</span>
                  </button>
                  <span className="top-divider"/>
                  <button className="icon-btn theme-btn" title="Toggle theme" onClick={()=>setTheme(theme==='vs-dark'?'light':'vs-dark')}>
                    {theme==='vs-dark'?<Sun size={16}/>:<Moon size={16}/>
                    }
                     </button>
                    </div>
                  </header>
 <div className="toolbar">
  <div className="select-wrap">
    <Code2 size={15}/>
    <select aria-label="Language" value={language} onChange={e=>setLanguage(e.target.value)}>{langs.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select><ChevronDown size={14}/></div><span className="version-pill">{current.version}</span><span className="toolbar-sep"/><button className="font-control" onClick={()=>setFontSize(s=>Math.max(11,s-1))}>A−</button><span className="font-size">{fontSize}px</span><button className="font-control" onClick={()=>setFontSize(s=>Math.min(22,s+1))}>A+</button><div className="toolbar-spacer"/><span className="save-state"><span className="save-dot"/>Saved locally</span><button className="reset-btn" onClick={reset}><RotateCcw size={14}/>Reset</button></div>
 <main className="workspace"><section className={`editor-panel ${mobilePane==='console'?'mobile-hidden':''}`}><div className="panel-heading"><div className="file-tabs"><button className={`file-tab ${activeFile===mainFilename?'active-file':''}`} onClick={()=>setActiveFile(mainFilename)}><span className="file-dot"/>{mainFilename}</button>{files.map(f=><button key={f.filename} className={`file-tab ${activeFile===f.filename?'active-file':''}`} onClick={()=>setActiveFile(f.filename)}><span className="file-dot extra-dot"/>{f.filename}<span onClick={e=>{e.stopPropagation();setFiles(prev=>prev.filter(x=>x.filename!==f.filename));setActiveFile(mainFilename);}} className="tab-close">×</span></button>)}{['java','c','cpp'].includes(language)&&<button className="add-file" title="Add source file" onClick={addFile}>+</button>}</div><div className="panel-tools"><span>UTF-8</span><span>Spaces: 2</span></div></div><div className="editor-wrap"><Editor key={`${language}-${activeFile}`} height="100%" language={activeFile.endsWith('.h')?(language==='c'?'c':'cpp'):current.monaco} value={displayCode} onChange={v=>setActiveCode(v||'')} onMount={editor=>{editorRef.current=editor}} theme={theme} options={{fontSize,fontFamily:'JetBrains Mono, monospace',minimap:{enabled:false},scrollBeyondLastLine:false,automaticLayout:true,padding:{top:20,bottom:20},lineNumbers:'on',renderLineHighlight:'all',wordWrap:'on',tabSize:2,overviewRulerBorder:false,hideCursorInOverviewRuler:true,contextmenu:true}}/></div><div className="editor-footer"><span>Ln {editorRef.current?.getPosition()?.lineNumber||1}, Col {editorRef.current?.getPosition()?.column||1}</span><span>DevVerse Editor</span></div></section>
 <div className="mobile-switch"><button className={mobilePane==='editor'?'active':''} onClick={()=>setMobilePane('editor')}><Code2 size={14}/>Editor</button><button className={mobilePane==='console'?'active':''} onClick={()=>setMobilePane('console')}><Terminal size={14}/>Console</button></div>
 <section className={`console-panel ${mobilePane==='editor'?'mobile-hidden':''}`}><div className="console-top"><div className="console-tabs"><button className={tab==='output'?'selected':''} onClick={()=>setTab('output')}>Output</button><button className={tab==='errors'?'selected':''} onClick={()=>setTab('errors')}>Errors{result?.stderr&&<span className="error-count">1</span>}</button><button className={tab==='stdin'?'selected':''} onClick={()=>setTab('stdin')}>Input</button></div><div className="console-tools">{result&&<><span className={`status-badge ${result.status}`}>{result.status.replace('_',' ')}</span><span className="runtime">{result.timeMs} ms</span></>}</div></div>
 {tab==='stdin'?<div className="stdin-area"><div className="stdin-label">Standard input <span>Provide input for your program</span></div><textarea value={stdin} onChange={e=>setStdin(e.target.value)} placeholder="Type input here..." /></div>:<div className="output-area">{error&&<div className="backend-error"><span className="error-mark">!</span><div><strong>{!API_BASE_URL?'Execution service is not configured':'Execution service unavailable'}</strong><p>{error}</p><button onClick={()=>void run()}>Retry connection <ExternalLink size={12}/></button></div></div>}{!error&&!result&&!busy&&<div className="empty-output"><div className="empty-icon"><Terminal size={20}/></div><strong>Ready when you are</strong><span>Run your code to see the output here</span><kbd>Ctrl <b>+</b> Enter</kbd></div>}{busy&&<div className="running"><LoaderCircle size={18}/><span>Running your code…</span></div>}{result&&!error&&<pre className="result-text">{tab==='output'?result.stdout||(!result.stderr?'Program finished with no output.':''):result.stderr||'No errors to display.'}</pre>}</div>}
 <div className="console-footer"><span><span className="connection-dot"/>{language==='javascript'||language==='python'?'Browser runtime':'Server runtime'}</span>{result&&<span>Exit code: {result.exitCode??'—'}</span>}</div></section></main>
 <footer className="bottom-bar"><div className="bottom-left"><span className="online-dot"/>All systems operational<span className="bottom-divider"/><span>11 languages</span></div><div className="bottom-right"><span>Built for curious minds</span><span className="bottom-divider"/><span className="brand-mini">DevVerse <span>✳</span></span></div><div className="run-buttons">{busy&&<button className="stop-btn" onClick={stop}><Square size={13} fill="currentColor"/>Stop</button>}<button className="run-btn" onClick={()=>void run()} disabled={busy}><Play size={14} fill="currentColor"/>{busy?'Running':'Run'}<kbd>⌘ ↵</kbd></button></div></footer></div>
}
