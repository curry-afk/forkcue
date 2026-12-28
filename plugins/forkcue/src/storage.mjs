import {createHash,randomUUID} from 'node:crypto';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {mkdirSync,renameSync,writeFileSync,rmSync,statSync,readFileSync,realpathSync} from 'node:fs';

export const MAX = 32 * 1024 * 1024;
export const digest = s => createHash('sha256').update(s).digest('hex').slice(0,16);

export function folder(cwd=process.cwd()) {
  const home = process.env.FORKCUE_HOME || join(homedir(),'.forkcue');
  return join(resolve(home),digest(realpathSync(cwd)));
}

export function loadText(path) {
  const meta = statSync(path);
  if (!meta.isFile() || meta.size>MAX) throw Error('Expected a regular file up to 32 MiB.');
  return readFileSync(path,'utf8');
}

export function save(dir,name,data) {
  if (Buffer.byteLength(data)>MAX) throw Error('State exceeds 32 MiB. Choose a new stream.');
  mkdirSync(dir,{recursive:true,mode:0o700});
  const path = join(dir,name);
  const tmp = join(dir,randomUUID()+'.tmp');
  try {
    writeFileSync(tmp,data,{flag:'wx',mode:0o600});
    renameSync(tmp,path);
  } finally { rmSync(tmp,{force:true}); }
  return path;
}
