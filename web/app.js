"use strict";
const $ = id => document.getElementById(id);
const code = $("code"), stdin = $("stdin"), enc = new TextEncoder();
let monacoEditor=null;
const presets = {
 c: {file:"main.c", icon:"C", compiler:"GCC / C17", snippets:{
 "Hello world":'#include <stdio.h>\n\nint main(void) {\n    printf("Hello, DevVerse!\\n");\n    return 0;\n}\n',
 "Read two numbers":'#include <stdio.h>\n\nint main(void) {\n    int a, b;\n    if (scanf("%d %d", &a, &b) != 2) return 1;\n    printf("%d\\n", a + b);\n    return 0;\n}\n',
 "Array traversal":'#include <stdio.h>\n\nint main(void) {\n    int arr[] = {4, 8, 15, 16, 23, 42};\n    for (int i = 0; i < 6; i++) {\n        printf("%d\\n", arr[i]);\n    }\n    return 0;\n}\n'}},
 cpp:{file:"main.cpp",icon:"C++",compiler:"G++ / C++20",snippets:{
 "Hello world":'#include <iostream>\n\nint main() {\n    std::cout << "Hello, DevVerse!\\n";\n    return 0;\n}\n',
 "Read two numbers":'#include <iostream>\n\nint main() {\n    int a, b;\n    if (!(std::cin >> a >> b)) return 1;\n    std::cout << a + b << "\\n";\n}\n',
 "Sort a vector":'#include <algorithm>\n#include <iostream>\n#include <vector>\n\nint main() {\n    std::vector<int> values{5, 2, 9, 1};\n    std::sort(values.begin(), values.end());\n    for (int x : values) std::cout << x << " ";\n}\n'}},
 java:{file:"Main.java",icon:"J",compiler:"OpenJDK / javac",snippets:{
 "Hello world":'public class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello, DevVerse!");\n    }\n}\n',
 "Read two numbers":'import java.util.*;\npublic class Main {\n    public static void main(String[] args) {\n        Scanner in = new Scanner(System.in);\n        System.out.println(in.nextInt() + in.nextInt());\n    }\n}\n'}},
 python:{file:"main.py",icon:"Py",compiler:"Python 3 / Interpreter",snippets:{
 "Hello world":'def main():\n    print("Hello, DevVerse!")\n\nif __name__ == "__main__":\n    main()\n',
 "Read two numbers":'a, b = map(int, input().split())\nprint(a + b)\n',
 "List comprehension":'numbers = [1, 2, 3, 4, 5]\nsquares = [n ** 2 for n in numbers]\nprint(squares)\n'}},
 javascript:{file:"main.js",icon:"JS",compiler:"Node.js / Runtime",snippets:{
 "Hello world":'const message = "Hello, DevVerse!";\nconsole.log(message);\n',
 "Read two numbers":'const fs = require("node:fs");\nconst [a, b] = fs.readFileSync(0, "utf8")\n  .trim().split(/\\s+/).map(Number);\nconsole.log(a + b);\n',
 "Array methods":'const numbers = [1, 2, 3, 4, 5];\nconst squares = numbers.map(n => n * n);\nconsole.log(squares);\n'}}
};
function read(key, fallback){try{return JSON.parse(localStorage.getItem("codeforge."+key)) ?? fallback;}catch{return fallback;}}
function save(key,value){try{localStorage.setItem("codeforge."+key,JSON.stringify(value));return true;}catch{return false;}}
let language=read("language","c");if(!Object.hasOwn(presets,language))language="c";
let drafts=read("drafts",{});if(!drafts||typeof drafts!=="object")drafts={};
let history=read("history",[]);if(!Array.isArray(history))history=[];
let font=Number(read("font",14));if(!Number.isFinite(font)||font<11||font>22)font=14;
let running=false, result=null, outputTab="output", inputTab="stdin", toastTimer;
function toast(message){$("toast").textContent=message;$("toast").classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>$("toast").classList.remove("show"),2300);}
function esc(value){return value.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");}
const keyword=/^(?:int|long|short|char|float|double|void|bool|auto|const|unsigned|signed|struct|class|public|private|protected|return|if|else|for|while|do|break|continue|switch|case|default|sizeof|typedef|enum|namespace|using|new|delete|static|include|def|import|from|as|in|is|not|and|or|True|False|None|try|except|finally|with|yield|raise|pass|let|var|function|async|await|throw|catch|true|false|null|undefined)$/;
function syntax(s){
 // Match full tokens, escape everything, and never insert raw user HTML.
 const rx=language==="python" ? /#[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*\b/g : /\/\*[\s\S]*?\*\/|\/\/[^\n]*|#[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*\b/g;
 let out="",last=0;
 for(const m of s.matchAll(rx)){
  const v=m[0]; let cls="";
  if(v.startsWith("//")||v.startsWith("/*")||(language==="python"&&v.startsWith("#")))cls="comment";
  else if(v.startsWith("#"))cls="preproc";
  else if(v[0]==='"'||v[0]==="'"||v[0]==="`")cls="str";
  else if(/^\d/.test(v))cls="num";
  else if(keyword.test(v))cls="kw";
  out+=esc(s.slice(last,m.index))+(cls?'<span class="'+cls+'">'+esc(v)+'</span>':esc(v));last=m.index+v.length;
 }
 return out+esc(s.slice(last))+"\n";
}
function scrollSync(){$("highlight").scrollTop=code.scrollTop;$("highlight").scrollLeft=code.scrollLeft;$("line-numbers").scrollTop=code.scrollTop;}
function position(){const before=code.value.slice(0,code.selectionStart),lines=before.split("\n");$("position").textContent="Ln "+lines.length+", Col "+(lines.at(-1).length+1);}
function updateEditor(persist=true){$("highlight").innerHTML=syntax(code.value);$("line-numbers").textContent=Array.from({length:code.value.split("\n").length},(_,i)=>i+1).join("\n");$("code-size").textContent=enc.encode(code.value).length+" B";position();scrollSync();if(persist){drafts[language]=code.value;const ok=save("drafts",drafts);$("saved-dot").title=ok?"Saved on this device":"Local save unavailable";$("saved-dot").textContent=ok?"●":"○";}}
function loadMonaco(){if(!window.require)return;window.require.config({paths:{vs:"https://cdn.jsdelivr.net/npm/monaco-editor@0.52.2/min/vs"}});window.require(["vs/editor/editor.main"],()=>{const node=$("monaco-editor");monacoEditor=monaco.editor.create(node,{value:code.value,language:language==="cpp"?"cpp":language==="javascript"?"javascript":language,theme:document.body.classList.contains("light")?"vs":"vs-dark",automaticLayout:true,minimap:{enabled:false},fontSize:font,tabSize:4,wordWrap:"off",scrollBeyondLastLine:false,quickSuggestions:true,suggestOnTriggerCharacters:true});monacoEditor.onDidChangeModelContent(()=>{code.value=monacoEditor.getValue();updateEditor();});node.classList.add("monaco-ready");});}
function selectLanguage(lang){
 if(running)return;language=lang;save("language",lang);const p=presets[lang];
 document.querySelectorAll(".language").forEach(b=>{const active=b.dataset.lang===lang;b.classList.toggle("active",active);b.setAttribute("aria-pressed",active);});
 $("filename").textContent=p.file;$("file-icon").textContent=p.icon;$("compiler-label").textContent=p.compiler;
 code.value=typeof drafts[lang]==="string"?drafts[lang]:p.snippets["Hello world"];if(monacoEditor){monacoEditor.setValue(code.value);monaco.editor.setModelLanguage(monacoEditor.getModel(),lang==="cpp"?"cpp":lang==="javascript"?"javascript":lang);}code.scrollTop=0;code.scrollLeft=0;code.setSelectionRange(0,0);updateEditor(false);
 $("snippets").replaceChildren(...Object.entries(p.snippets).map(([name,source])=>{const b=document.createElement("button");b.textContent=name;b.addEventListener("click",()=>{if(running)return;if(code.value!==source&&!confirm("Replace the current source with this snippet?"))return;code.value=source;updateEditor();if(name==="Read two numbers"&&!stdin.value){stdin.value="3 5";save("stdin",stdin.value);}code.focus();});return b;}));
 clearResult();
}
function setFont(value){font=Math.max(11,Math.min(22,value));document.body.style.setProperty("--font-size",font+"px");if(monacoEditor)monacoEditor.updateOptions({fontSize:font});save("font",font);scrollSync();}
function setTheme(theme){document.body.classList.toggle("light",theme==="light");if(window.monaco&&monacoEditor)monaco.editor.setTheme(theme==="light"?"vs":"vs-dark");$("theme").textContent=theme==="light"?"☾":"☼";save("theme",theme);}
function setInputTab(tab){inputTab=tab;document.querySelectorAll("[data-input-tab]").forEach(b=>{b.classList.toggle("active",b.dataset.inputTab===tab);b.setAttribute("aria-pressed",b.dataset.inputTab===tab);});$("stdin-panel").classList.toggle("hidden",tab!=="stdin");$("tests-panel").classList.toggle("hidden",tab!=="tests");}
function setOutputTab(tab){outputTab=tab;document.querySelectorAll("[data-output-tab]").forEach(b=>{b.classList.toggle("active",b.dataset.outputTab===tab);b.setAttribute("aria-pressed",b.dataset.outputTab===tab);});renderOutput();}
const labels={success:"Completed",compile_error:"Compilation error",runtime_error:"Runtime error",timeout:"Time limit exceeded",output_limit:"Output limit exceeded",worker_error:"Worker unavailable"};
function renderOutput(){
 $("empty-output").classList.toggle("hidden",!!result||running);
 $("output-text").classList.toggle("hidden",!result&&!running);
 if(running&&!result){$("output-text").textContent="Executing in local container…";return;}
 if(!result){$("output-text").textContent="";return;}
 if(outputTab==="output")$("output-text").textContent=result.stdout|| (result.status==="success"?"(Program produced no output)":"(No output — see Diagnostics)");
 else $("output-text").textContent=[result.compiler_messages,result.stderr,result.truncated?"Output was truncated.":""].filter(Boolean).join("\n\n")||"No diagnostics.";
}
function clearResult(){result=null;$("result-status").className="result-status";$("result-status").innerHTML="<i></i> Ready";$("result-time").textContent="— ms";$("diagnostic-count").classList.add("hidden");$("test-result").classList.add("hidden");setOutputTab("output");}
function setResult(data,test){
 result=data;
 $("result-status").className="result-status "+(data.status==="success"?"success":"error");
 $("result-status").replaceChildren(document.createElement("i"),document.createTextNode(" "+(labels[data.status]||"Execution failed")));
 $("result-time").textContent=(data.duration_ms??0)+" ms"+(data.compile_ms?" · compile "+data.compile_ms+" ms":"");
 $("diagnostic-count").classList.toggle("hidden",!data.stderr&&!data.compiler_messages);
 setOutputTab(data.status!=="success"&&!data.stdout?"diagnostics":"output");
 const box=$("test-result");box.classList.add("hidden");
 if(test){const normalized=s=>String(s).replace(/\r\n/g,"\n").trimEnd();const pass=data.status==="success"&&normalized(data.stdout)===normalized(test.expected);box.className="test-result "+(pass?"pass":"fail");box.textContent=pass?"✓ Test passed — output matches":"✗ Test failed\nExpected: "+test.expected+"\nActual: "+(data.stdout||"(empty)");}
}
async function health(){
 try{const r=await fetch("/api/health",{cache:"no-store",signal:AbortSignal.timeout(7000)});const v=await r.json();$("engine").className="engine "+(v.ready?"ready":"offline");$("engine-label").textContent=v.ready?"Local engine ready":"Engine offline";}
 catch{$("engine").className="engine offline";$("engine-label").textContent="Engine offline";}
}
async function run(testMode=false){
 if(running)return;
 let payload={language,code:code.value,stdin:testMode?$("test-input").value:stdin.value};
 if(!payload.code.trim()){toast("Enter source code first.");return;}
 if(enc.encode(payload.code).length>64000||enc.encode(payload.stdin).length>32000){toast("Source or input exceeds its size limit.");return;}
 const test=testMode?{expected:$("expected").value}:null;
 running=true;clearResult();$("result-status").className="result-status running";$("result-status").innerHTML="<i></i> Running";$("run").disabled=true;$("run-test").disabled=true;document.querySelectorAll(".language").forEach(b=>b.disabled=true);renderOutput();
 let data;
 try{
 const response=await fetch("/api/run",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(40000)});
 data=await response.json();
 if(!data.status)data={status:"worker_error",stdout:"",stderr:data.error||"Request failed.",duration_ms:0};
 }catch(err){data={status:"worker_error",stdout:"",stderr:"Could not reach the local execution server. Start DevVerse and try again.",duration_ms:0};}
 running=false;$("run").disabled=false;$("run-test").disabled=false;document.querySelectorAll(".language").forEach(b=>b.disabled=false);
 setResult(data,test);
 history.unshift({language:payload.language,date:new Date().toISOString(),result:data});history=history.slice(0,15);save("history",history);health();
}
function openModal(title){$("modal-title").textContent=title;$("modal-body").replaceChildren();$("modal").showModal();return $("modal-body");}
$("help").addEventListener("click",()=>{const b=openModal("Local engine setup");const p=document.createElement("p");p.textContent="Install Python 3 and configure NsJail on a supported Linux server. From the repository, run:";const pre=document.createElement("pre");pre.textContent="bash start.sh";const note=document.createElement("p");note.textContent="Execution stays disabled until NsJail and its profile are installed. Review deploy/ before exposing the service.";b.append(p,pre,note);});
$("history").addEventListener("click",()=>{const b=openModal("Recent runs");if(!history.length){b.textContent="No runs yet. Execute a program to start your history.";return;}history.forEach(entry=>{const button=document.createElement("button");button.className="history-entry";const a=document.createElement("strong");a.textContent=(entry.language||"").toUpperCase()+" · "+(labels[entry.result?.status]||"Run");const t=document.createElement("span");t.textContent=new Date(entry.date).toLocaleString();button.append(a,t);button.addEventListener("click",()=>{if(!running&&entry.result){setResult(entry.result,null);$("modal").close();}});b.append(button);});const clear=document.createElement("button");clear.textContent="Clear run history";clear.addEventListener("click",()=>{history=[];save("history",history);$("modal").close();toast("Run history cleared");});b.append(clear);});
$("close-modal").addEventListener("click",()=>$("modal").close());
$("theme").addEventListener("click",()=>setTheme(document.body.classList.contains("light")?"dark":"light"));
$("font-down").addEventListener("click",()=>setFont(font-1));$("font-up").addEventListener("click",()=>setFont(font+1));
$("reset").addEventListener("click",()=>{if(confirm("Reset the current file to Hello world?")){code.value=presets[language].snippets["Hello world"];updateEditor();code.focus();}});
$("copy").addEventListener("click",async()=>{try{await navigator.clipboard.writeText(code.value);toast("Source copied");}catch{code.select();toast("Select and copy the source manually.");}});
$("download").addEventListener("click",()=>{const blob=new Blob([code.value],{type:"text/plain;charset=utf-8"});const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=presets[language].file;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast("Source downloaded");});
$("run").addEventListener("click",()=>run(false));$("run-test").addEventListener("click",()=>run(true));
$("clear-output").addEventListener("click",()=>{if(!running)clearResult();});$("clear-input").addEventListener("click",()=>{if(inputTab==="stdin"){stdin.value="";save("stdin","");}else{$("test-input").value="";$("expected").value="";}});
document.querySelectorAll(".language").forEach(b=>b.addEventListener("click",()=>selectLanguage(b.dataset.lang)));
document.querySelectorAll("[data-output-tab]").forEach(b=>b.addEventListener("click",()=>setOutputTab(b.dataset.outputTab)));
document.querySelectorAll("[data-input-tab]").forEach(b=>b.addEventListener("click",()=>setInputTab(b.dataset.inputTab)));
code.addEventListener("input",()=>updateEditor());code.addEventListener("scroll",scrollSync);["click","keyup","select"].forEach(e=>code.addEventListener(e,position));
code.addEventListener("keydown",event=>{if(event.key==="Tab"){event.preventDefault();code.setRangeText("    ",code.selectionStart,code.selectionEnd,"end");updateEditor();}else if(event.key==="Enter"&&!event.ctrlKey&&!event.metaKey){event.preventDefault();const previous=code.value.slice(0,code.selectionStart).split("\n").at(-1);let indent=previous.match(/^\s*/)[0];if(/[{:][ \t]*$/.test(previous))indent+="    ";code.setRangeText("\n"+indent,code.selectionStart,code.selectionEnd,"end");updateEditor();}});
document.addEventListener("keydown",e=>{if((e.ctrlKey||e.metaKey)&&e.key==="Enter"){e.preventDefault();run(inputTab==="tests");}});
stdin.addEventListener("input",()=>save("stdin",stdin.value));stdin.value=read("stdin","")||"";
setTheme(read("theme","dark"));setFont(font);selectLanguage(language);setInputTab("stdin");health();setTimeout(loadMonaco,0);
