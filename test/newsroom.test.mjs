import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';

const temp=fs.mkdtempSync(path.join(os.tmpdir(),'newsroom-test-'));
process.env.NEWSROOM_HOME=temp;
const {DIRS,save,POLICY,enabled}=await import('../lib/env.mjs');
const {db}=await import('../lib/db.mjs');
const {parseFeed}=await import('../lib/feeds.mjs');
const {clusterNew}=await import('../lib/cluster.mjs');
const {verify,storyStats}=await import('../lib/gate.mjs');
const {TitleBatch}=await import('../lib/accelerate.mjs');
const {similarity}=await import('../lib/text.mjs');
const {schedule,dispatch}=await import('../lib/schedule.mjs');
const {uploadImages}=await import('../lib/instagram.mjs');
after(()=>{db.close();fs.rmSync(temp,{recursive:true,force:true})});
test('fresh install blocks all uploads without a network call',async()=>{
  assert(!enabled()); assert(!POLICY.publish.auto);
  await assert.rejects(uploadImages([],'fixture'),/Preview mode/);
  for(const args of [['install.mjs','--install'],['setup.mjs','enable'],['newsroom.mjs','resume']]){
    assert.notEqual(spawnSync(process.execPath,args).status,0);
  }
});
test('isolated configuration, private permissions and no auto-enable',()=>{
  const r=spawnSync(process.execPath,['setup.mjs','configure','sample','demo/images','뉴스룸','#뉴스룸','v23.0']);
  assert.equal(r.status,0);
  assert.equal(fs.statSync(DIRS.settings).mode & 0o777,0o600);
  assert(!fs.existsSync(DIRS.live));assert(!fs.existsSync(DIRS.token));
});
test('wrong Instagram identity fails before publishing',async()=>{
  const value=randomUUID();
  save(DIRS.token,{access_token:value});
  const child=spawnSync(process.execPath,['--input-type=module','-e',`
    import assert from 'node:assert/strict';
    import {me} from './lib/instagram.mjs';
    global.fetch=async(url,opt)=>{
      assert(!url.includes('access_token')); assert(opt.headers.Authorization.startsWith('Bearer '));
      return Response.json({username:'wrong'});
    };
    await assert.rejects(me,/불일치/);
  `],{encoding:'utf8'});
  assert.equal(child.status,0);assert(!(child.stdout+child.stderr).includes(value));
});
test('RSS, Atom, dates, tracking removal and duplicate assignment',()=>{
  const [a]=parseFeed('<item><title>서울 강남 폭우</title><link>https://example.org/?utm_source=a&amp;id=1</link></item>');
  assert.equal(a.url,'https://example.org/?id=1');
  assert.equal(a.published_at,null);
  assert.equal(parseFeed('<entry><title>기사</title><updated>bad</updated></entry>')[0].published_at,null);
  const q=db.prepare('INSERT OR IGNORE INTO items(source,guid,title,fetched_at) VALUES(?,?,?,?)');
  for(const s of ['sbs','khan','sbs'])q.run(s,'1',a.title,new Date().toISOString());
  assert.equal(clusterNew(),2);assert.equal(clusterNew(),0);
  assert.equal(db.prepare('select count(distinct story_id) n from items').get().n,1);
  assert.equal(db.prepare('pragma integrity_check').get().integrity_check,'ok');
});
test('cross-check ownership and exclusions',()=>{
  const a={id:1,source:'yna'},b={id:2,source:'yonhaptv'};
  const t={same_event_item_ids:[1,2],has_numbers:true};
  assert(!verify({},t,[a,b]).pass);
  assert(!verify({},t,[a,{...b,source:'newsis'}]).pass);
  assert(verify({},t,[a,{...b,source:'khan'}]).pass);
  assert(!storyStats({},[{...a,breaking:1,published_at:null}]).breaking);
});
test('all 1440 KST minute boundaries and caps',()=>{
  const p=POLICY.publish,start=Date.parse('2026-01-01T00:00:00+09:00');
  const rows=Array.from({length:15},(_,i)=>({slot:p.slots_kst[i]||'breaking',published_at:new Date(start).toISOString()}));
  for(let i=0;i<1440;i++){
    const now=start+i*60000;
    const hm=new Date(now+9*3600000).toISOString().slice(11,16);
    const due=hm<p.close_kst?p.slots_kst.filter(t=>t<=hm).at(-1)||null:null;
    assert.equal(dispatch(schedule(p,[],now),false),due);
    assert.equal(dispatch(schedule(p,rows,now),true),null);
  }
});
test('native and JS score parity',()=>{
  const a=['서울에서 비','서울 비','😀','[속보]','',...Array.from({length:80},(_,i)=>'경제 '+i)];
  const b=new TitleBatch(),pairs=[],expected=[];
  for(const x of a)for(const y of a){pairs.push(b.encode(x),b.encode(y));expected.push(similarity(x,y))}
  assert.deepEqual([...b.scores(pairs)],expected);
});
