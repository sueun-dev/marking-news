import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const HOME = path.resolve(process.env.NEWSROOM_HOME || path.join(os.homedir(),'Library/Application Support/MarkingNewsKit'));
if (HOME === APP_DIR || HOME.startsWith(APP_DIR + path.sep)) throw Error('Keep NEWSROOM_HOME outside the checkout');
const file = f => path.join(HOME,f);
export const DIRS = {home:HOME, logs:file('logs'),out:file('out'),media:file('media-repo'),
  db:file('newsroom.db'),lock:file('newsroom.lock'),pause:file('PAUSED'),settings:file('settings.json'),
  token:file('instagram.json'),live:file('publish-enabled')};
for(const d of [HOME,DIRS.logs,DIRS.out]) fs.mkdirSync(d,{recursive:true,mode:0o700});
export function save(f,value){
  const tmp=f+'.'+process.pid+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify(value),{mode:0o600,flag:'wx'});
  fs.renameSync(tmp,f);
}
const json = f=>JSON.parse(fs.readFileSync(f,'utf8'));
export const settings=fs.existsSync(DIRS.settings)?json(DIRS.settings):{};
export const POLICY=json(path.join(APP_DIR,'config/policy.json'));
export const SOURCES=json(path.join(APP_DIR,'config/sources.json')).sources;
export const SOURCE=Object.fromEntries(SOURCES.map(s=>[s.id,s]));
if(settings.username) POLICY.brand={handle:'@'+settings.username,name:settings.brand,tag:settings.tag};
export function enabled(){
  return !!settings.username && fs.existsSync(DIRS.live) && !fs.existsSync(DIRS.pause) &&
    fs.readFileSync(DIRS.live,'utf8')===JSON.stringify(settings);
}
POLICY.publish.auto=enabled();
export const CHROME=process.env.CHROME||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
export const CODEX=process.env.CODEX_BIN||'codex';
