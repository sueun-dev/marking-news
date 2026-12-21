// Run from a new checkout. No login, publishing, daemon or real news request.
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';

const root=path.dirname(fileURLToPath(import.meta.url));
if(process.platform!=='darwin'||Number(process.versions.node.split('.')[0])<24)
  throw Error('This installer requires macOS with Node.js 24+ and npm.');
if(fs.existsSync(path.join(root,'node_modules')) && !fs.existsSync(path.join(root,'node_modules','.marking-local')))
  throw Error('Use a fresh checkout to preserve existing dependencies.');
let home;
try{home=fs.mkdtempSync(path.join(path.dirname(root),'marking-demo-'))}
catch{home=fs.mkdtempSync(path.join(os.tmpdir(),'marking-demo-'))}
const env={...process.env,NEWSROOM_HOME:home,NEWSROOM_RENDERER:'canvas',npm_config_cache:path.join(home,'npm-cache')};
function run(bin,args,extra={},optional=false){
  const r=spawnSync(bin,args,{cwd:root,env:{...env,...extra},stdio:'inherit'});
  if(r.status!==0&&!optional)throw Error('Failed: '+bin+' '+args.join(' '));
  return r.status===0;
}
const node=(...args)=>run(process.execPath,args);
console.log('Isolated demo:',home);
run('npm',['ci','--include=optional','--ignore-scripts','--no-audit','--no-fund','--fetch-retries=2']);
fs.writeFileSync(path.join(root,'node_modules','.marking-local'),'');
run(process.execPath,['--test'],{MARKING_NATIVE:'0'});
const native=run('/bin/sh',['lib/native/build.sh'],{},true);
if(native){
  run(process.execPath,['--input-type=module','-e',
    "import {native} from './lib/accelerate.mjs'; if(!native) process.exit(1)"],{MARKING_NATIVE:'1'});
  run(process.execPath,['--test'],{MARKING_NATIVE:'1'});
}else console.log('C++ unavailable. Using JavaScript.');
node('install.mjs','--check');
node('demo.mjs');
process.env.NEWSROOM_HOME=home;
const {DIRS,enabled}=await import('./lib/env.mjs');
if(enabled()||[DIRS.settings,DIRS.token,DIRS.live].some(f=>fs.existsSync(f)))throw Error('Demo isolation failed');
console.log('LOCAL_SETUP_OK | 3 PNGs | publishing OFF | no accounts connected');
console.log('Next: ask whether to connect Codex or Instagram. No credentials in chat.');
