#!/usr/bin/env node
// @marking.news 자동 뉴스룸
//   node newsroom.mjs tick [--dry-run]        한 바퀴: 수집→묶기→판단→검증→작성→검수→렌더→게시 (launchd가 2분마다 실행)
//   node newsroom.mjs status                  소스 상태, 최근 이슈, 지금 뜨는 후보
//   node newsroom.mjs story <id>              이슈 하나의 기사·판단·원고·검수·기록
//   node newsroom.mjs run <id> [--no-publish] 이슈 하나를 지금 바로 진행 (중요도 기준·멈춤 무시, 검증 게이트·검수는 그대로)
//   node newsroom.mjs release <id>            보류(held)된 이슈를 다시 진행 대상으로
//   node newsroom.mjs correct <id> --wrong "…" --right "…"   정정 스토리 게시
//   node newsroom.mjs pause | resume          자동 게시 멈춤/재개
import fs from 'node:fs';
import path from 'node:path';
import { DIRS, POLICY, enabled } from './lib/env.mjs';
import { db, P, J, now, getStory, storyItems, updateStory, event } from './lib/db.mjs';
import { scheduleState, tick, advance, statusReport, storyStats } from './lib/pipeline.mjs';
import { triage } from './lib/llm.mjs';
import { verify } from './lib/gate.mjs';
import { log } from './lib/log.mjs';

const [cmd, ...rest] = process.argv.slice(2);
const flag = n => rest.includes(n);
const val = n => { const i = rest.indexOf(n); return i >= 0 ? rest[i + 1] : undefined; };

function withLock(fn) {
  if (fs.existsSync(DIRS.lock)) {
    const pid = +fs.readFileSync(DIRS.lock, 'utf8');
    let alive = false; try { process.kill(pid, 0); alive = true; } catch {}
    const age = Date.now() - fs.statSync(DIRS.lock).mtimeMs;
    if (alive && age < 30 * 60e3) { console.log(`이미 실행 중 (pid ${pid})`); return; }
  }
  fs.writeFileSync(DIRS.lock, String(process.pid));
  return fn().finally(() => fs.rmSync(DIRS.lock, { force: true }));
}

if (cmd === 'schedule') {
  console.log(JSON.stringify({enabled:POLICY.publish.auto&&!fs.existsSync(DIRS.pause),slots:POLICY.publish.slots_kst,...scheduleState()}));
} else if (cmd === 'tick') {
  if (!enabled() && !flag('--dry-run')) {
    await withLock(() => tick({ dryRun: true })); // 멈춤 중에도 수집·판단은 계속, 게시만 안 함
  } else await withLock(() => tick({ dryRun: flag('--dry-run') }));
} else if (cmd === 'status') {
  const r = statusReport();
  console.log(!enabled() ? '⏸  자동 게시 멈춤 상태 (resume으로 재개)\n' : '▶︎ 자동 게시 켜짐\n');
  console.log('소스'); for (const s of r.sources) console.log(`  ${s.fails ? '✗' : '✓'} ${s.source.padEnd(10)} 마지막 성공 ${s.last_ok?.slice(11, 16) || '-'}${s.fails ? `  실패 ${s.fails}회: ${s.last_error}` : ''}`);
  console.log('\n24시간 이슈 상태'); console.log('  ' + r.stories24h.map(x => `${x.status} ${x.n}`).join(' · '));
  console.log('\n지금 뜨는 후보'); for (const h of r.hot) console.log(`  #${h.id} 매체 ${h.groups}곳${h.breaking ? ' [속보]' : ''} ${h.title}`);
  console.log('\n최근 처리'); for (const s of r.recent) console.log(`  #${s.id} ${s.status.padEnd(9)} ${s.title || ''}${s.permalink ? '  ' + s.permalink : ''}${s.hold_reason && s.status !== 'published' ? `  (${s.hold_reason.slice(0, 80)})` : ''}`);
} else if (cmd === 'story') {
  const s = getStory(+rest[0]); if (!s) throw new Error('없는 이슈');
  const items = storyItems(s.id);
  console.log(`#${s.id} [${s.status}] ${s.title}\n  ${JSON.stringify(storyStats(s, items))}`);
  for (const i of items) console.log(`  - [${i.id}] ${i.source} ${i.published_at?.slice(11, 16)} ${i.breaking ? '[속보] ' : ''}${i.title}`);
  for (const k of ['triage', 'gate', 'draft', 'qa']) if (s[k]) console.log(`\n${k}:`, JSON.stringify(P(s[k]), null, 1));
  console.log('\n기록:'); for (const e of db.prepare('SELECT * FROM events WHERE story_id=? ORDER BY id').all(s.id)) console.log(`  ${e.at.slice(5, 16)} [${e.stage}] ${e.msg}`);
  if (s.render_dir) console.log('\n카드:', s.render_dir);
} else if (cmd === 'run') {
  await withLock(async () => {
    let s = getStory(+rest[0]);
    if (['open', 'rejected', 'stale', 'held'].includes(s.status)) {
      const items = storyItems(s.id);
      const t = await triage(items, s.parent_id ? { id: s.parent_id, summary: getStory(s.parent_id).title } : null);
      const g = verify(s, t, items);
      console.log(`판단: ${t.event_summary} (중요도 ${t.newsworthiness}, ${t.category}, ${t.types.join(',')})\n검증: ${g.pass ? '통과' : '미통과'} — ${g.reason}`);
      updateStory(s.id, { triage: J(t), gate: J(g), triage_count: s.triage_count + 1, title: t.event_summary, status: g.pass ? 'approved' : s.status, hold_reason: g.pass ? null : g.reason, attempts: 0, next_attempt_at: null });
      event(s.id, 'manual', `수동 실행: ${g.reason}`);
      if (!g.pass) return;
    }
    s = await advance(getStory(s.id), { manual: true, publishEnabled: enabled() && !flag('--no-publish'), stopAfter: flag('--no-publish') ? 'rendered' : undefined });
    console.log(`→ ${s.status}${s.permalink ? ' ' + s.permalink : ''}${s.hold_reason && s.status === 'held' ? '\n  보류 사유: ' + s.hold_reason : ''}${s.render_dir ? '\n  카드: ' + s.render_dir : ''}`);
  });
} else if (cmd === 'release') {
  const s = getStory(+rest[0]);
  const to = s.render_dir ? 'rendered' : s.draft ? 'ready' : s.gate ? 'approved' : 'open';
  updateStory(s.id, { status: to, hold_reason: null, attempts: 0, next_attempt_at: null });
  event(s.id, 'manual', `보류 해제 → ${to}`); console.log(`#${s.id} → ${to}`);
} else if (cmd === 'correct') {
  const { renderCorrection } = await import('./lib/render.mjs');
  const { uploadImages, createStory, publish } = await import('./lib/instagram.mjs');
  const s = getStory(+rest[0]); const wrong = val('--wrong'), right = val('--right');
  if (!s?.published_at || !wrong || !right) throw new Error('사용법: correct <게시된 id> --wrong "…" --right "…"');
  const outDir = path.join(DIRS.out, `correction-${s.id}-${Date.now()}`);
  const png = await renderCorrection({ wrong, right, postDate: new Date(s.published_at).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' }), outDir });
  if (!enabled() || flag('--dry-run')) { console.log('정정 카드:', png); process.exit(0); }
  const [url] = await uploadImages([png], `correction-${s.id}`);
  const cid = await createStory(url);
  const r = await publish(cid, '');
  db.prepare('INSERT INTO corrections(story_id, created_at, status, wrong, right, media_id) VALUES (?,?,?,?,?,?)').run(s.id, now(), 'posted', wrong, right, r.id);
  event(s.id, 'correction', `정정 스토리 게시 ${r.id}`); console.log('정정 스토리 게시 완료', r.id);
} else if (cmd === 'pause') { fs.writeFileSync(DIRS.pause, now()); console.log('자동 게시 멈춤 (수집·판단은 계속)'); }
else if (cmd === 'resume') { if(!fs.existsSync(DIRS.live)) throw Error('Run setup.mjs enable first'); fs.rmSync(DIRS.pause, { force: true }); console.log('자동 게시 재개'); }
else { console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter(l => l.startsWith('//')).join('\n')); }
