// Keep the standalone page usable directly from disk, with identical core logic.
import {readFileSync,writeFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const html=read('ForkCue.html');
const start='/* BEGIN GENERATED ENGINE */',end='/* END GENERATED ENGINE */';
if (!html.includes(start) || !html.includes(end)) throw Error('Missing engine markers.');
const engine=['plugins/forkcue/src/input.mjs','plugins/forkcue/src/core.mjs','bench/demo.mjs']
  .map(f=>read(f).replace(/^import .+;\n/gm,'').replace(/^export /gm,'')).join('\n');
if (/<\/script/i.test(engine)) throw Error('Unexpected script end tag.');
const out=html.slice(0,html.indexOf(start))+start+'\n'+engine+end+html.slice(html.indexOf(end)+end.length);
if (process.argv.includes('--check')) {
  if (out!==html) throw Error('Run npm run build and commit ForkCue.html.');
} else writeFileSync(new URL('../ForkCue.html',import.meta.url),out);
