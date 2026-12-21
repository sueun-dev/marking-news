// 중복 방지: 같은 사건을 다룬 여러 소스 기사를 하나의 story로 묶는다.
// 이미 게시한 story에 붙는 새 기사는 그 story가 흡수하고, 새 전개(속보·추가 보도 급증)가 보이면 후속 story를 만든다.
import { db, now, event } from './db.mjs';
import { POLICY } from './env.mjs';
import { similarity, words } from './text.mjs';
import { log } from './log.mjs';

const C = POLICY.cluster;
const CLOSED = new Set(['rejected', 'stale', 'merged']);

export function clusterNew() {
  const items = db.prepare('SELECT * FROM items WHERE story_id IS NULL ORDER BY published_at').all();
  if (!items.length) return 0;
  const since = new Date(Date.now() - C.followup_lookback_hours * 3600e3).toISOString();
  const stories = db.prepare('SELECT id, status, published_at, updated_at FROM stories WHERE updated_at >= ?').all(since);
  // story마다 최근 제목 8개를 대표로
  const rep = new Map(), index = new Map();
  const addRep = (sid, title) => {
    const arr = rep.get(sid) || []; arr.push(title); if (arr.length > 8) arr.shift(); rep.set(sid, arr);
    for (const w of words(title)) { if (!index.has(w)) index.set(w, new Set()); index.get(w).add(sid); }
  };
  const meta = new Map(stories.map(s => [s.id, s]));
  for (const s of stories) {
    for (const r of db.prepare('SELECT title FROM items WHERE story_id = ? ORDER BY id DESC LIMIT 8').all(s.id)) addRep(s.id, r.title);
  }
  const lookback = Date.now() - C.lookback_hours * 3600e3;
  const setStory = db.prepare('UPDATE items SET story_id = ? WHERE id = ?');
  const newStory = db.prepare('INSERT INTO stories(status, parent_id, created_at, updated_at, first_seen, title) VALUES (?,?,?,?,?,?)');
  const touch = db.prepare('UPDATE stories SET updated_at = ? WHERE id = ?');
  let made = 0;

  for (const it of items) {
    const cands = new Set();
    for (const w of words(it.title)) for (const sid of index.get(w) || []) cands.add(sid);
    let best = null, bestScore = 0;
    for (const sid of cands) {
      const m = meta.get(sid);
      if (!m || CLOSED.has(m.status)) continue;
      const score = Math.max(...rep.get(sid).map(t => similarity(it.title, t))) + (m.status === 'open' ? 0.02 : 0);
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
export function detectFollowups() {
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
export function mergeStories() {
  const since = new Date(Date.now() - 6 * 3600e3).toISOString();
  const rows = db.prepare(`SELECT id FROM stories WHERE status='open' AND updated_at >= ?`).all(since);
  const titles = new Map(rows.map(r => [r.id, db.prepare('SELECT title FROM items WHERE story_id=? LIMIT 12').all(r.id).map(x => x.title)]));
  const index = new Map();
  for (const [sid, ts] of titles) for (const t of ts) for (const w of words(t)) { if (!index.has(w)) index.set(w, new Set()); index.get(w).add(sid); }
  const gone = new Set();
  let merged = 0;
  for (const [a, ta] of titles) {
    if (gone.has(a)) continue;
    const cands = new Set(); for (const t of ta) for (const w of words(t)) for (const s of index.get(w) || []) if (s > a && !gone.has(s)) cands.add(s);
    for (const b of cands) {
      const sims = [];
      for (const x of ta) for (const y of titles.get(b)) sims.push(similarity(x, y));
      sims.sort((p, q) => q - p);
      const score = sims.length >= 2 ? (sims[0] + sims[1]) / 2 : sims[0];
      if (score >= C.merge_threshold) {
        db.prepare('UPDATE items SET story_id=? WHERE story_id=?').run(a, b);
        db.prepare(`UPDATE stories SET status='merged', parent_id=? WHERE id=?`).run(a, b);
        titles.set(a, [...ta, ...titles.get(b)].slice(0, 12)); gone.add(b); merged++;
      }
    }
  }
  if (merged) log('cluster', `갈라진 이슈 ${merged}건 병합`);
}
