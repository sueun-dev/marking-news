import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {DIRS} from './lib/env.mjs';
import {notify} from './lib/log.mjs';
const domain='gui/'+process.getuid(), label='dev.markingnews.kit.tick', job=domain+'/'+label;
const ctl=(...args)=>spawnSync('/bin/launchctl',args,{encoding:'utf8',timeout:10000});
const log=path.join(DIRS.logs,'newsroom.log');
const alerts=path.join(DIRS.logs,'last-alert');
const age=f=>fs.existsSync(f)?Date.now()-fs.statSync(f).mtimeMs:Infinity;
function alert(message){
  if(age(alerts)<1800000 && fs.readFileSync(alerts,'utf8')===message)return;
  fs.writeFileSync(alerts,message);
  notify('marking.news 점검',message);
}
if(fs.existsSync(DIRS.pause)){alert('자동 게시 일시정지 상태입니다.');process.exitCode=0;}
else {
  const state=ctl('print',job);
  if(state.status!==0){
    const r=ctl('bootstrap',domain,path.join(os.homedir(),'Library/LaunchAgents',label+'.plist'));
    alert(r.status===0?'뉴스룸 재등록 완료':'뉴스룸 등록 실패. launchd 확인 필요');
  } else {
    let lines=[];
    if(fs.existsSync(log)){
      const fd=fs.openSync(log,'r'),buf=Buffer.alloc(131072);
      const n=fs.readSync(fd,buf,0,buf.length,Math.max(0,fs.fstatSync(fd).size-buf.length));
      fs.closeSync(fd);
      lines=buf.toString('utf8',0,n).trim().split('\n');
    }
    const tick=lines.findLast(l=>l.includes('[tick] 완료'));
    const delay=tick?Date.now()-Date.parse(tick.slice(0,24)):Infinity;
    if(delay>600000 && !/state = running/.test(state.stdout) && age(DIRS.lock)>600000){
      const r=ctl('kickstart',job);
      alert(r.status===0?'10분간 완료 기록이 없어 재실행 요청':'재실행 실패. 뉴스룸 확인 필요');
    } else if(delay>1800000) alert('30분간 완료 기록 없음. 실행 상태 점검 필요');
    else {
      const recent=lines.filter(l=>Date.parse(l.slice(0,24))>Date.now()-1800000);
      const failures=recent.filter(l=>/실패\(\d+회\)/.test(l));
      if(failures.length>=3)alert('30분 내 처리 실패 3회 이상. AI 인증과 게시 로그 확인 필요');
    }
    console.log(new Date().toISOString(),'last tick seconds',Math.round(delay/1000));
  }
}
