import {join} from 'node:path';
import {mkdirSync,rmSync,existsSync} from 'node:fs';
import {estimate,pack} from '../plugins/forkcue/src/core.mjs';
import {redact} from '../plugins/forkcue/src/input.mjs';
import {folder,loadText,save} from '../plugins/forkcue/src/storage.mjs';
import {runTurn} from './codex.mjs';

export function planTurn(state, query, {budget=900, at=64000, fresh=false, pins=[]}={}) {
  if (!Number.isSafeInteger(at) || at<1) throw Error('Use a positive --at value.');
  query=query.trim().replace(/\r\n/g,'\n');
  if (!query || redact(query)!==query) throw Error('Empty question or possible secret/control character. Review the question before sending.');
  if (!state) return {route:'start',prompt:query,query};
  if (state.version!==1 || !/^[a-z0-9][\w-]{0,127}$/i.test(state.id) || !Array.isArray(state.messages)) throw Error('Invalid local stream.');
  const pressure=Math.max(state.observed||0,state.visible||0)+estimate(query);
  if (!fresh && pressure<at) return {route:'resume',id:state.id,prompt:query,query,pressure};
  const result=pack(state.messages,{query,budget,pins});
  // If the log is very short but usage was high (e.g. a long internal tool loop),
  // prefer to resume rather than silently sending a longer handoff.
  if (!fresh && result.warnings.every(x=>x==='no-gain') && !result.ready)
    return {route:'resume',id:state.id,prompt:query,query,pressure,reason:'no-gain'};
  if (!result.ready) {
    const {lost,requiredBudget}=result.stats;
    throw Error(`Rollover stopped (${result.warnings.join(', ')}). Required IDs missing: ${lost.join(', ')||'none'}. Priority lines need ~${requiredBudget} units. Review history first.`);
  }
  return {route:'rollover',prompt:result.prompt,stats:result.stats,pressure,query};
}

export function streamDir(name='main') {
  if (!/^[\w-]{1,48}$/.test(name)) throw Error('Invalid --stream name. Use letters, digits, _ and -.');
  return join(folder(),'stream-'+name);
}
export function readState(dir) {
  const file=join(dir,'state.json');
  return existsSync(file) ? JSON.parse(loadText(file)) : null;
}

export async function ask(query,options,run=runTurn) {
  const dir=streamDir(options.stream);
  if (options.dryRun) return planTurn(readState(dir),query,options);
  const lock=join(dir,'in-use');
  mkdirSync(dir,{recursive:true,mode:0o700});
  try { mkdirSync(lock,{mode:0o700}); }
  catch { throw Error(`Stream locked. Verify no task is running before clearing ${lock}`); }
  try {
    const state=readState(dir);
    const plan=planTurn(state,query,options);
    console.error(`[ForkCue] ${plan.route} ${plan.reason||''} · ${options.write?'workspace-write':'read-only'} · one Codex task`);
    const {id,usage,records}=await run(plan,!!options.write);
    const clean=records.map(({role,text})=>({role,text:redact(text)}));
    // Keep original turns across boundaries. Never append a handoff back to the index.
    const messages=[...(state?.messages || []),...clean];
    const visible=(plan.route==='resume'?state.visible:0)+estimate(plan.prompt)+
      clean.slice(1).reduce((n,r)=>n+estimate(r.text),0);
    const observed=Number(usage.input_tokens||0) + Number(usage.output_tokens||0);
    try {
      save(dir,'state.json',JSON.stringify({version:1,id,usage,visible,observed,messages}));
    } catch (e) {
      throw Error(`Codex completed ${id} but the local save failed. Do not retry blindly. ${e.message}`);
    }
    return {id,route:plan.route,usage,answer:clean.filter(x=>x.role==='assistant').map(x=>x.text).join('\n')};
  } finally { rmSync(lock,{recursive:true,force:true}); }
}
