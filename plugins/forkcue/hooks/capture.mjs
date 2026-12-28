import {readFileSync, lstatSync} from 'node:fs';
import {isAbsolute} from 'node:path';
import {folder, digest, loadText, save} from '../src/storage.mjs';
import {parse} from '../src/input.mjs';
import {pack} from '../src/core.mjs';

// Never run Codex, send context to the model, or change an existing transcript here.
function capture(e) {
  if (e.hook_event_name !== 'PreCompact' || e.trigger !== 'auto' || e.agent_id) return {};
  if (!e.transcript_path || !e.cwd || !e.session_id ||
      !isAbsolute(e.transcript_path) || lstatSync(e.transcript_path).isSymbolicLink()) throw Error();
  const raw = loadText(e.transcript_path);
  const meta = JSON.parse(raw.slice(0,raw.indexOf('\n')).trim());
  if (meta?.type!=='session_meta' || meta.payload?.id!==e.session_id || meta.payload?.source?.subagent) throw Error();
  const result = pack(parse(raw).messages,{budget:Number(process.env.FORKCUE_BUDGET || 1100)});
  if (!result.ready) return {systemMessage:'ForkCue: incomplete or too short for a useful handoff. Continuing native compaction.'};
  const id = digest(e.session_id);
  const path = save(folder(e.cwd),id+'.md',result.prompt);
  const note = `ForkCue: local handoff (~${result.stats.output} units) saved to ${path}. Review before using in a new chat.`;
  if (process.env.FORKCUE_PAUSE==='1')
    return {continue:false, stopReason:note, systemMessage:note};
  return {systemMessage:note};
}
try { console.log(JSON.stringify(capture(JSON.parse(readFileSync(0,'utf8'))))); }
catch { console.log(JSON.stringify({systemMessage:'ForkCue: transcript unavailable or unsupported. Continuing normally. Try forkcue thread ID.'})); }
