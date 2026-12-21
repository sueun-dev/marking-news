import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline/promises';
import {APP_DIR,HOME,DIRS,settings,save,CHROME,CODEX,enabled} from './lib/env.mjs';
import {me} from './lib/instagram.mjs';
import {native} from './lib/accelerate.mjs';

const [cmd,...args]=process.argv.slice(2);
const run=(bin,a)=>execFileSync(bin,a,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000}).trim();
const check=(label,fn)=>{
  try{const ok=fn();console.log(label,ok?'OK':'MISSING');return !!ok}
  catch{console.log(label,'UNAVAILABLE');return false}
};
async function verify(){
  if(!settings.repo || !settings.username) throw Error('Run npm run setup first.');
  const account=await me();
  const info=JSON.parse(run('gh',['repo','view',settings.repo,'--json','visibility,viewerPermission,defaultBranchRef']));
  if(info.visibility!=='PUBLIC'||info.defaultBranchRef?.name!=='main'||!['ADMIN','MAINTAIN','WRITE'].includes(info.viewerPermission))
    throw Error('Choose a dedicated writable public media repository with a main branch.');
  console.log('Read checks passed: @'+account.username,settings.repo);
}
async function main(){
  if(cmd==='configure'){
    if(fs.existsSync(DIRS.settings)) throw Error('Profile exists. Use a new NEWSROOM_HOME for another account.');
    const rl=createInterface({input:process.stdin,output:process.stdout});
    const ask=async (label,i)=>String(args[i]??await rl.question(label+' ')).trim();
    try{
      const username=(await ask('Instagram username',0)).replace(/^@/,'').toLowerCase();
      const repo=await ask('Dedicated GitHub media repo (owner/name)',1);
      const brand=await ask('Brand (letters, spaces, digits)',2);
      const tag=await ask('Brand hashtag',3);
      const version=(await ask('Graph API version [v23.0]',4))||'v23.0';
      if(!/^[a-z0-9_.]{1,30}$/.test(username)||!/^[a-zA-Z0-9-]+\/[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(repo)||repo.toLowerCase()==='sueun-dev/marking-news'||
        !/^[\p{L}\p{N} ._-]{1,24}$/u.test(brand)||!/^#[\p{L}\p{N}_]{1,32}$/u.test(tag)||!/^v\d{1,2}\.\d$/.test(version))throw Error('Invalid profile fields');
      save(DIRS.settings,{username,repo,brand,tag,version});
      console.log('Saved profile. Publishing OFF.');
    }finally{rl.close()}
  }else if(cmd==='doctor'){
    const fontReady=await import('./lib/canvas.mjs').then(m=>m.checkFont()).catch(()=>false);
    check('Optional Chrome',()=>fs.existsSync(CHROME));
    const required=[
      check('Node 24+',()=>Number(process.versions.node.split('.')[0])>=24),
      check('Korean Canvas renderer',()=>fontReady),
      check('Codex CLI',()=>run(CODEX,['--version'])),
      check('Codex login',()=>{run(CODEX,['login','status']);return true})
    ];
    check('Optional C++',()=>native);
    check('Publishing: GitHub CLI',()=>{run('gh',['auth','status','--hostname','github.com']);return true});
    check('Publishing: local token present',()=>fs.existsSync(DIRS.token));
    console.log('Publishing',enabled()?'enabled':'off');
    if(!required.every(Boolean))process.exitCode=1;
  }else if(cmd==='preview'){
    const dest=fs.mkdtempSync(path.join(HOME,'preview-'));
    if(fs.existsSync(DIRS.settings))save(path.join(dest,'settings.json'),settings);
    const {spawnSync}=await import('node:child_process');
    const env={...process.env,NEWSROOM_HOME:dest,NEWSROOM_VERBOSE:'1'};
    const result=spawnSync(process.execPath,[path.join(APP_DIR,'newsroom.mjs'),'tick','--dry-run'],{env,stdio:'inherit'});
    console.log('Preview workspace',dest);
    if(result.status!==0)throw Error('Preview failed. Inspect the preview logs.');
    const {DatabaseSync}=await import('node:sqlite');
    const db=new DatabaseSync(path.join(dest,'newsroom.db'),{readOnly:true});
    console.table(db.prepare('SELECT status,count(*) AS n FROM stories GROUP BY status').all());
    const n=db.prepare("SELECT count(*) AS n FROM stories WHERE status='rendered'").get().n;
    db.close();
    if(!n){console.log('No preview passed editorial checks. Inspect logs before continuing.');process.exitCode=2}
  }else if(cmd==='verify') await verify();
  else if(cmd==='enable'){
    if(!settings.username||args[0]!==('@'+settings.username)||args[1]!==settings.repo||args[2]!=='--allow-public-posts')
      throw Error('Confirm @username, media repository and --allow-public-posts.');
    await verify();
    save(DIRS.live,settings);
    fs.rmSync(DIRS.pause,{force:true});
    console.log('Publishing enabled for @'+settings.username+'. Check schedule before installing launchd.');
  }else if(cmd==='disable'){
    fs.rmSync(DIRS.live,{force:true});console.log('Publishing OFF. Existing external requests may finish.');
  }else throw Error('Use configure, doctor, preview, verify, enable or disable.');
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
