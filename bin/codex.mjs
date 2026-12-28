import {spawn} from 'node:child_process';
import {join,delimiter} from 'node:path';
import {existsSync} from 'node:fs';
import {createInterface} from 'node:readline';
import {MAX} from '../plugins/forkcue/src/storage.mjs';
import {parse,redact} from '../plugins/forkcue/src/input.mjs';

function command(args) {
  // No shell, including on Windows. Support the official npm installation's Node entry.
  if (process.env.FORKCUE_CODEX) return [process.env.FORKCUE_CODEX,args];
  if (process.platform==='win32') {
    for (const dir of (process.env.PATH||'').split(delimiter).filter(Boolean)) {
      const exe=join(dir,'codex.exe');
      const js=join(dir,'node_modules','@openai','codex','bin','codex.js');
      if (existsSync(exe)) return [exe,args];
      if (existsSync(js)) return [process.execPath,[js,...args]];
    }
    throw Error('Set FORKCUE_CODEX to the absolute path to codex.exe.');
  }
  return ['codex',args];
}

function child(args) {
  const [file,argv]=command(args);
  const p=spawn(file,argv,{stdio:['pipe','pipe','inherit'],shell:false,windowsHide:true});
  p.stdin.on('error',()=>{}); // Early exit is handled through error/close below.
  return p;
}

export async function runTurn(plan,write=false) {
  const flags=['exec','--sandbox',write?'workspace-write':'read-only','--json'];
  if (plan.route==='resume') flags.push('resume',plan.id);
  const p=child([...flags,'-']);
  const done=new Promise(resolve=>{
    p.once('error',e=>resolve({error:e}));
    p.once('close',code=>resolve({code}));
  });
  p.stdin.end(plan.prompt);
  let id,usage,failed=false,bytes=0;
  const events=[];
  for await (const line of createInterface({input:p.stdout, crlfDelay:Infinity})) {
    bytes+=Buffer.byteLength(line);
    if (bytes>MAX) { p.kill(); throw Error('Codex event stream exceeds 32 MiB. Inspect the session before retrying.'); }
    if (!line.trim()) continue;
    let e;
    try { e=JSON.parse(line); } catch { failed=true; continue; }
    if (e.type==='thread.started') id=e.thread_id;
    if (e.type==='turn.completed') usage=e.usage || {};
    if (e.type==='turn.failed') failed=true;
    if (e.type==='error' || e.type==='turn.failed')
      console.error(redact(String(e.message ?? e.error?.message ?? 'Codex error')));
    if (e.type==='item.completed') events.push(e);
  }
  const exit=await done;
  if (exit.error) throw exit.error;
  if (exit.code!==0 || failed || !usage || !/^[\w-]{1,128}$/.test(id||'') || id.startsWith('-') ||
      (plan.route==='resume' && plan.id!==id))
    throw Error('No complete Codex turn. Local state unchanged. Inspect the original thread before retrying.');
  const records=parse([{role:'user',text:plan.query},...events]).messages;
  return {id,usage,records};
}

// Read stored, visible turns only. Never start or resume a model turn here.
export async function withServer(action) {
  const p=child(['app-server','--listen','stdio://']);
  let seq=0, fatal;
  const pending=new Map();
  function fail(e) {
    fatal=e;
    for (const job of pending.values()) job.reject(e);
    pending.clear();
  }
  p.once('error',fail);
  p.once('close',()=>fail(Error('Codex app-server closed unexpectedly.')));
  const lines=createInterface({input:p.stdout,crlfDelay:Infinity});
  lines.on('line',line=>{
    let res;
    try { res=JSON.parse(line); } catch { return; }
    if (res.method && res.id!==undefined) {
      send({id:res.id,error:{code:-32601,message:'Read-only client'}});
      return;
    }
    const job=pending.get(res.id);
    if (!job) return;
    pending.delete(res.id);
    if (res.error) job.reject(Error(redact(String(res.error.message))));
    else job.resolve(res.result);
  });
  function send(obj) { p.stdin.write(JSON.stringify(obj)+'\n'); }
  async function request(method,params) {
    if (fatal) throw fatal;
    const id=++seq;
    let timer;
    try {
      return await new Promise((resolve,reject)=>{
        pending.set(id,{resolve,reject});
        timer=setTimeout(()=>reject(Error('Codex app-server timed out.')),20000);
        send({id,method,params});
      });
    } finally { clearTimeout(timer); pending.delete(id); }
  }
  try {
    await request('initialize',{clientInfo:{name:'forkcue',title:'ForkCue',version:'0.1.0'}});
    send({method:'initialized'});
    return await action(request);
  } finally { lines.close(); p.stdin.end(); p.kill(); }
}

export async function readThread(request,threadId) {
  if (!/^[a-z0-9][\w-]{0,127}$/i.test(threadId)) throw Error('Invalid thread ID.');
  const turns=[],seen=new Set();
  let cursor,bytes=0;
  do {
    const page=await request('thread/turns/list',{threadId,limit:25,itemsView:'full',sortDirection:'asc',cursor});
    bytes+=Buffer.byteLength(JSON.stringify(page));
    if (bytes>MAX || seen.size>1000) throw Error('Thread too large. Export one segment instead.');
    if (!Array.isArray(page.data)) throw Error('Unsupported app-server response.');
    turns.push(...page.data);
    cursor=page.nextCursor;
    if (cursor && seen.has(cursor)) throw Error('Repeated page cursor.');
    seen.add(cursor);
  } while (cursor);
  return parse(turns).messages;
}
