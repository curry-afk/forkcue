#!/usr/bin/env node
import {parseArgs} from 'node:util';
import {readFileSync} from 'node:fs';
import {folder,loadText,MAX} from '../plugins/forkcue/src/storage.mjs';
import {parse,listChats,redact} from '../plugins/forkcue/src/input.mjs';
import {pack} from '../plugins/forkcue/src/core.mjs';
import {readThread,withServer} from './codex.mjs';
import {ask,readState,streamDir} from './flow.mjs';
import {demo,exampleQuery} from '../bench/demo.mjs';

const usage=`ForkCue 0.1 · local, query-aware context handoffs

  forkcue demo [-q QUESTION] [-b 265]
  forkcue pack FILE|- [-q QUESTION] [-b 900] [--pin 3.1] [--json]
  forkcue chats conversations.json                  list titles, then pack with --chat INDEX
  forkcue ls                                        list local Codex threads for this folder
  forkcue thread ID [-q QUESTION] [-b 900]          read Codex history through app-server
  forkcue history [-q QUESTION] [--stream main]      repack an ask journal
  forkcue ask QUESTION|- [--at 64000] [--fresh] [--stream main] [--dry-run] [--write]
  forkcue path                                      show private workspace data folder

Only ask without --dry-run sends a task to Codex. Default sandbox: read-only.
Compression is local. Counts are heuristic text units, not quota or measured tokens.
Use --json to audit all recognized excerpts (can contain private data).`;

function input(file) {
  if (!file) throw Error('Provide a file path or - for stdin.');
  if (file!=='-') return loadText(file);
  const raw=readFileSync(0);
  if (raw.length>MAX) throw Error('Input exceeds 32 MiB.');
  return raw.toString('utf8');
}

async function main() {
  const str={type:'string'},flag={type:'boolean'};
  const {positionals:[cmd,arg,...extra],values:v}=parseArgs({allowPositionals:true,options:{
    query:{...str,short:'q'},budget:{...str,short:'b'},json:flag,chat:str,at:str,stream:str,
    pin:{...str,multiple:true},fresh:flag,'dry-run':flag,write:flag,help:{...flag,short:'h'}
  }});
  if (!cmd || v.help) return console.log(usage);
  if (extra.length) throw Error('Quote the entire question as one argument.');
  if (cmd==='path') return console.log(folder());
  if (cmd==='chats') return console.log(JSON.stringify(listChats(JSON.parse(input(arg))),null,2));
  if (cmd==='ls') {
    const threads=await withServer(req=>req('thread/list',{cwd:process.cwd(),limit:40,archived:false}));
    for (const t of threads.data) console.log(t.id,redact(t.name || t.preview || '').slice(0,100).replace(/\s+/g,' '));
    return;
  }
  const opts={query:v.query ?? (cmd==='demo'?exampleQuery:''), budget:Number(v.budget ?? (cmd==='demo'?265:900)),
    stream:v.stream,at:Number(v.at ?? 64000),pins:v.pin || [],write:v.write,fresh:v.fresh,dryRun:v['dry-run']};
  if (!Number.isInteger(opts.budget) || opts.budget<96 || opts.budget>16000) throw Error('Use a budget of 96 to 16000.');
  if (cmd==='ask') {
    if (v.query!==undefined || !arg) throw Error('Use forkcue ask "your question" or pipe to forkcue ask -');
    const result=await ask(arg==='-' ? input(arg) : arg,opts);
    if (v.json || opts.dryRun) return console.log(JSON.stringify(result,null,2));
    console.error(`[ForkCue] ${result.id} · Codex reported ${result.usage.input_tokens??'?'} input, ${result.usage.cached_input_tokens??'?'} cached, ${result.usage.output_tokens??'?'} output`);
    return console.log(result.answer || '(No visible assistant message.)');
  }
  let messages;
  switch(cmd) {
    case 'demo': messages=demo(); break;
    case 'pack': messages=parse(input(arg),v.chat===undefined?undefined:Number(v.chat)).messages; break;
    case 'thread': messages=await withServer(req=>readThread(req,arg||'')); break;
    case 'history':
      messages=readState(streamDir(opts.stream))?.messages;
      if (!messages) throw Error('There is no local history for this stream.');
      break;
    default: throw Error(usage);
  }
  const result=pack(messages,opts),s=result.stats;
  if (v.json) return console.log(JSON.stringify(result,null,2));
  console.error(`[ForkCue] ~${s.input} → ${s.output} units · ${s.kept}/${s.total} excerpts · ${s.lost.length} priority omissions · 0 model calls`);
  if (result.warnings.length) console.error('Review:',result.warnings.join(', '));
  if (s.lost.length) {
    console.error(`Missing ${s.lost.join(', ')}. Try -b ${s.requiredBudget} or inspect --json.`);
    process.exitCode=2;
    return;
  }
  console.log(result.prompt);
}

main().catch(e=>{console.error('ForkCue:',redact(e.message));process.exitCode=1;});
