import {atomic,syncTerms} from './cache.mjs';
// 중복 방지: 같은 사건을 다룬 여러 소스 기사를 하나의 story로 묶는다.
// 이미 게시한 story에 붙는 새 기사는 그 story가 흡수하고, 새 전개(속보·추가 보도 급증)가 보이면 후속 story를 만든다.
import { db, now, event } from './db.mjs';
import { POLICY } from './env.mjs';
import { TitleBatch } from './accelerate.mjs';

import { log } from './log.mjs';

const C = POLICY.cluster;


export function clusterNew(){return atomic(clusterBatch);}
function clusterBatch() {
  const items = db.prepare('SELECT id,title,published_at FROM items WHERE story_id IS NULL ORDER BY published_at').all();
  if (!items.length) return 0;
  const since = new Date(Date.now() - C.followup_lookback_hours * 3600e3).toISOString();
  const batch=new TitleBatch();
  syncTerms();
  const keys = [...new Set(items.flatMap(it=>[...batch.words(it.title)]))];
  const wanted=new Set(keys);
  // Read candidate stories in the original rowid order, including ALL of
  // their latest eight titles. False positives from older titles are harmless.
  const stories = db.prepare(`SELECT s.id,s.status,s.updated_at,i.title
    FROM stories s CROSS JOIN items i ON i.story_id=s.id
    WHERE s.id IN (SELECT j.story_id FROM mark_terms_v1 t JOIN items j ON j.id=t.item
                   WHERE t.term IN (SELECT value FROM json_each(?)))
      AND s.updated_at>=? AND s.status NOT IN ('merged','rejected','stale')
    ORDER BY s.id,i.id DESC`);
  stories.setReturnArrays(true);
  // story마다 최근 제목 8개를 대표로
  const rep = new Map(), index = new Map();
  const addRep = (sid, title) => {
    const arr = rep.get(sid) || []; arr.push(title); if (arr.length > 8) arr.shift(); rep.set(sid, arr);
    for (const w of batch.words(title)) { if(!wanted.has(w))continue; if (!index.has(w)) index.set(w, new Set()); index.get(w).add(sid); }
  };
  const meta = new Map();
  if(keys.length)for(const [id,status,updated_at,title] of stories.all(JSON.stringify(keys),since)){
    if(!meta.has(id))meta.set(id,{id,status,updated_at});
    if((rep.get(id)?.length||0)<8)addRep(id,title);
  }

  const lookback = Date.now() - C.lookback_hours * 3600e3;
  const setStory = db.prepare('UPDATE items SET story_id = ? WHERE id = ?');
  const newStory = db.prepare('INSERT INTO stories(status, parent_id, created_at, updated_at, first_seen, title) VALUES (?,?,?,?,?,?)');
  const touch = db.prepare('UPDATE stories SET updated_at = ? WHERE id = ?');
  let made = 0;

  for (const it of items) {
    const cands = new Set();
    for (const w of batch.words(it.title)) for (const sid of index.get(w) || []) cands.add(sid);
    const pairs=[];
    if(cands.size){
      const x=batch.encode(it.title);
      for(const sid of cands)for(const t of rep.get(sid))pairs.push(x,batch.encode(t));
    }
    const scores=batch.scores(pairs);
    let best=null,bestScore=0,at=0;
    for(const sid of cands){
      const m=meta.get(sid);
      let high=0;
      for(let j=0;j<rep.get(sid).length;j++)high=Math.max(high,scores[at++]);
      const score=high+(m.status==='open'?0.02:0);
      const recent = Date.parse(m.updated_at) >= lookback;
      if (score > bestScore && (recent || score >= C.followup_threshold)) { best = m; bestScore = score; }
    }
    let sid;
    if (best && bestScore >= C.threshold) {
      sid = best.id;
    } else if (best && best.status === 'published' && bestScore >= C.followup_threshold) {
      sid = best.id; // 게시된 이슈의 관련 기사 → 일단 흡수, 후속 판단은 detectFollowups
    } else {
      const r = newStory.run('open', null, now(), now(), it.published_at || now(), it.title);
      sid = Number(r.lastInsertRowid);
      meta.set(sid, { id: sid, status: 'open', updated_at: now() });
      made++;
    }
    setStory.run(sid, it.id);
    touch.run(now(), sid);
    addRep(sid, it.title);
  }
  log('cluster', `기사 ${items.length}건 묶음 → 새 이슈 ${made}개`);
  return items.length;
}

// 게시된 이슈에 게시 이후 속보가 붙었거나 새 보도가 3곳 이상 늘면 후속 story로 떼어낸다
export function detectFollowups(){return atomic(followupBatch);}
function followupBatch() {
  const pubs = db.prepare(`SELECT * FROM stories WHERE status = 'published' AND published_at >= ?`)
    .all(new Date(Date.now() - C.followup_lookback_hours * 3600e3).toISOString());
  for (const s of pubs) {
    const after = db.prepare('SELECT * FROM items WHERE story_id = ? AND fetched_at > ?').all(s.id, s.published_at);
    if (!after.length) continue;
    const groups = new Set(after.map(i => i.source));
    const hasBreaking = after.some(i => i.breaking);
    if (!hasBreaking && groups.size < 3) continue;
    const r = db.prepare('INSERT INTO stories(status, parent_id, created_at, updated_at, first_seen, title) VALUES (?,?,?,?,?,?)')
      .run('open', s.id, now(), now(), after[0].published_at || now(), after.at(-1).title);
    const fid = Number(r.lastInsertRowid);
    db.prepare('UPDATE items SET story_id = ? WHERE story_id = ? AND fetched_at > ?').run(fid, s.id, s.published_at);
    event(fid, 'followup', `#${s.id}의 후속 후보 (게시 후 기사 ${after.length}건)`);
    log('cluster', `후속 후보 #${fid} ← #${s.id}`);
  }
}

// 2차 병합: 제목 표현이 달라 갈라진 같은 사건 묶음을 합친다 (양쪽 다 아직 게시 전일 때만).
// 잘못 합쳐져도 triage에서 AI가 같은 사건 기사만 골라내므로 안전망이 있다.
export function mergeStories(){return atomic(mergeBatch);}
function mergeBatch() {
  const since = new Date(Date.now() - 6 * 3600e3).toISOString();
  const rows = db.prepare(`SELECT s.id,i.title FROM stories s CROSS JOIN items i ON i.story_id=s.id
    WHERE s.status='open' AND s.updated_at >= ? ORDER BY s.id,i.id`);
  rows.setReturnArrays(true);
  const batch=new TitleBatch(), titles=new Map();
  for(const [id,title] of rows.all(since)){
    if(!titles.has(id)) titles.set(id,[]);
    const list=titles.get(id);
    if(list.length<12) list.push(title);
  }
  const index = new Map();
  for (const [sid, ts] of titles) for (const t of ts) for (const w of batch.words(t)) { if (!index.has(w)) index.set(w, new Set()); index.get(w).add(sid); }
  const gone = new Set();
  let merged = 0;

  for (const [a, ta] of titles) {
    if (gone.has(a)) continue;
    const cands = new Set(); for (const t of ta) for (const w of batch.words(t)) for (const s of index.get(w) || []) if (s > a && !gone.has(s)) cands.add(s);
    if(!cands.size)continue;
    const pairs=[];
    for(const b of cands)for(const x of ta)for(const y of titles.get(b))pairs.push(batch.encode(x),batch.encode(y));
    const scores=batch.scores(pairs);
    let at=0;
    for(const b of cands){
      const count=ta.length*titles.get(b).length;
      let first=0,second=0;
      for(let i=0;i<count;i++){
        const score=scores[at++];
        if(score>=first){second=first;first=score;}else if(score>second)second=score;
      }
      const score=count>1?(first+second)/2:first;
      if (score >= C.merge_threshold) {
        db.prepare('UPDATE items SET story_id=? WHERE story_id=?').run(a, b);
        db.prepare(`UPDATE stories SET status='merged', parent_id=? WHERE id=?`).run(a, b);
        titles.set(a, [...ta, ...titles.get(b)].slice(0, 12)); gone.add(b); merged++;
      }
    }
  }
  if (merged) log('cluster', `갈라진 이슈 ${merged}건 병합`);
}
