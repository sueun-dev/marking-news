// launchd runs from a permanent checkout. No home-directory copies or shared labels.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {DIRS,HOME,APP_DIR,enabled,CHROME,CODEX} from './lib/env.mjs';
const folder=path.join(os.homedir(),'Library/LaunchAgents');
const domain='gui/'+process.getuid();
const ctl=(...args)=>execFileSync('/bin/launchctl',args,{stdio:'pipe'});
const jobs=[
  ['tick',['newsroom.mjs','tick'],120],
  ['watchdog',['watchdog.mjs'],300],
  ['refresh',['connect.mjs','refresh'],604800]
].map(([id,args,interval])=>{
  const name='dev.markingnews.kit.'+id;
  return {name,file:path.join(folder,name+'.plist'),args,interval};
});
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const str=s=>'<string>'+esc(s)+'</string>';
function plist({name,args,interval}){
  const env={NEWSROOM_HOME:HOME,CHROME,CODEX_BIN:CODEX,PATH:process.env.PATH};
  return `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>Label</key>${str(name)}
<key>WorkingDirectory</key>${str(APP_DIR)}
<key>ProgramArguments</key><array>${[process.execPath,...args].map(str).join('')}</array>
<key>EnvironmentVariables</key><dict>${Object.entries(env).map(([k,v])=>'<key>'+k+'</key>'+str(v)).join('')}</dict>
<key>StartInterval</key><integer>${interval}</integer>
<key>RunAtLoad</key>${interval===120?'<true/>':'<false/>'}
<key>StandardOutPath</key>${str(path.join(DIRS.logs,name+'.out'))}
<key>StandardErrorPath</key>${str(path.join(DIRS.logs,name+'.err'))}
</dict></plist>`;
}
const action=process.argv[2];
if(action==='--check'){
  for(const j of jobs)execFileSync('/usr/bin/plutil',['-lint','-'],{input:plist(j)});
  console.log('3 launchd files validated, nothing installed');
}else if(action==='--uninstall'){
  for(const {file,name} of [...jobs].reverse()){
    if(!fs.existsSync(file))continue;
    const text=fs.readFileSync(file,'utf8');
    if(!text.includes(str(HOME))||!text.includes(str(APP_DIR)))throw Error('Different installation: '+name);
    let loaded=true;
    try{ctl('print',domain+'/'+name)}catch{loaded=false}
    if(loaded)ctl('bootout',domain+'/'+name);
    fs.unlinkSync(file);
  }
}else if(action==='--install'){
  if(!enabled())throw Error('Publishing is not authorized');
  if(jobs.some(j=>fs.existsSync(j.file)))throw Error('Already installed. Check current jobs before replacing.');
  execFileSync(process.execPath,[path.join(APP_DIR,'setup.mjs'),'doctor'],{stdio:'inherit'});
  execFileSync(process.execPath,[path.join(APP_DIR,'setup.mjs'),'verify'],{stdio:'inherit'});
  fs.mkdirSync(folder,{recursive:true});
  for(const j of jobs){
    fs.writeFileSync(j.file,plist(j),{flag:'wx',mode:0o600});
    ctl('bootstrap',domain,j.file);
    ctl('print',domain+'/'+j.name);
    console.log('Registered',j.name);
  }
}else throw Error('Use --check, --install or --uninstall');
