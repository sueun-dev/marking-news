// 수집 → 묶기 → 판단 → 검증 → 작성 → 검수 → 렌더 → 업로드 → 게시. 각 단계 결과를 DB에 저장하고,
// 실패하면 백오프 후 같은 단계부터 다시 한다. 5번 실패하거나 되돌릴 수 없는 오류면 보류(held)하고 알린다.
import fs from 'node:fs';
import {schedule,dispatch} from './schedule.mjs';
import path from 'node:path';
import { db, now, J, P, event, updateStory, getStory, storyItems } from './db.mjs';
import { POLICY, DIRS, SOURCE } from './env.mjs';
import { log, notify } from './log.mjs';
import { collect } from './feeds.mjs';
import { clusterNew, detectFollowups, mergeStories } from './cluster.mjs';
import { candidates, storyStats, verify } from './gate.mjs';
import { triage, write, proofread } from './llm.mjs';
import { runQA } from './qa.mjs';
import { buildSlides, renderCards } from './render.mjs';
import { uploadImages, createCarousel, publish } from './instagram.mjs';
import { similarity } from './text.mjs';
import { SUICIDE_FOOTER } from './editorial.mjs';

const MAX_ATTEMPTS = 5;
const INFLIGHT = ['approved', 'ready', 'rendered', 'uploaded', 'container'];

function fail(story, stage, e) {
  const attempts = (story.attempts || 0) + 1;
  const permanent = e?.permanent || attempts >= MAX_ATTEMPTS;
  const wait = Math.min(30, 2 ** attempts) * 60e3;
  log(stage, `#${story.id} 실패(${attempts}회): ${e.message}`);
  event(story.id, stage, `실패: ${e.message}`);
  if (permanent) {
    updateStory(story.id, { status: 'held', hold_reason: `${stage} 실패: ${e.message}`.slice(0, 500), last_error: e.message, attempts });
    notify('marking.news 게시 보류', `#${story.id} ${stage} 단계 실패 — node newsroom.mjs story ${story.id}`);
  } else {
    updateStory(story.id, { attempts, last_error: e.message, next_attempt_at: new Date(Date.now() + wait).toISOString() });
  }
}
const ok = (id, patch, stage, msg) => { updateStory(id, { ...patch, attempts: 0, last_error: null, next_attempt_at: null }); event(id, stage, msg); log(stage, `#${id} ${msg}`); };

function parentInfo(story) {
  if (!story.parent_id) return null;
  const p = getStory(story.parent_id);
  const t = P(p.triage) || {}, d = P(p.draft) || {};
  return { id: p.id, summary: `${t.event_summary || p.title} / 게시 제목: ${d.cover?.headline || ''} / ${d.body?.map(b => b.points.join(' ')).join(' ') || ''}`.slice(0, 1500) };
}

function sensitiveHold(t) {
  const S = POLICY.sensitive;
  if (t.sensitive.suicide && S.suicide === 'hold') return '자살 관련 이슈 (정책상 자동 게시 보류)';
  return null;
}

// ---------- 단계별 ----------
async function stageTriage(story, stats) {
  const items = storyItems(story.id);
  // Avoid sending an empty news packet when all matching sources are excluded.
  if (!items.some(i=>i.source!=='newsis' && SOURCE[i.source] && SOURCE[i.source].llm!=='none')) return;
  const t = await triage(items, parentInfo(story));
  const patch = { triage: J(t), triage_count: story.triage_count + 1, groups_at_triage: stats.groups };
  const need = t.breaking ? POLICY.detect.min_newsworthiness_breaking : POLICY.detect.min_newsworthiness;
  if (story.parent_id && !t.is_new_development) { ok(story.id, { ...patch, status: 'rejected', hold_reason: '후속이지만 새 전개 없음' }, 'triage', '후속 아님 → 흡수'); return; }
  if (t.newsworthiness < need) { ok(story.id, patch, 'triage', `중요도 ${t.newsworthiness} < ${need} → 대기 (${t.event_summary})`); return; }
  const hold = sensitiveHold(t);
  if (hold) { ok(story.id, { ...patch, status: 'held', hold_reason: hold }, 'triage', hold); notify('marking.news 보류', `#${story.id} ${hold}`); return; }
  const g = verify(story, t, items);
  if (!g.pass) { ok(story.id, { ...patch, gate: J(g), status: g.wait ? 'open' : 'rejected', hold_reason: g.reason }, 'gate', `검증 미통과: ${g.reason}`); return; }
  ok(story.id, { ...patch, gate: J(g), status: 'approved', title: t.event_summary }, 'gate', `검증 통과(${g.reason}), 중요도 ${t.newsworthiness}: ${t.event_summary}`);
}

async function stageWrite(story) {
  const items = storyItems(story.id);
  const t = P(story.triage);
  // 작성 직전에 다시 검증 (그 사이 기사가 늘었을 수 있음)
  const g = verify(story, t, items);
  if (!g.pass) { ok(story.id, { status: 'open', gate: J(g) }, 'gate', `재검증 미통과: ${g.reason}`); return; }
  let feedback = null, draft = null, qa = null, proof = null;
  const reviewHistory = [];
  for (let round = 0; round <= POLICY.llm.max_revisions; round++) {
    draft = await write({ items, triage: t, gate: g, parent: parentInfo(story), feedback });
    if (t.sensitive.suicide && !/109/.test(draft.caption)) draft.caption += SUICIDE_FOOTER;
    qa = runQA({ draft, items, gate: g, triage: t });
    proof = await proofread({ draft, items: items.filter(i => draft.used_item_ids.includes(i.id) || t.same_event_item_ids.includes(i.id)) });
    const proofErrors = proof.issues.filter(i => i.severity === 'error').map(i => `[교정] ${i.where}: ${i.problem} → ${i.fix}`);
    const errors = [...qa.errors, ...proofErrors];
    event(story.id, 'qa', `${round + 1}차 원고 검수: ${errors.length ? errors.join(' | ') : '통과'}`);
    if (!errors.length) {
      ok(story.id, { status: 'ready', draft: J(draft), gate: J(g), qa: J({ ...qa, proof: proof.issues, rounds: round + 1 }) }, 'write', `원고 완료 (${round + 1}차, 슬라이드 ${draft.body.length + 2}장)`);
      return;
    }
    reviewHistory.push([round + 1 + '차 검수', ...errors].join('\n'));
    feedback = JSON.stringify(draft) + '\n이전 검수에서 고친 부분을 되돌리지 말 것. 마지막 지적을 반영한 뒤 표지 질문과 둘째 장 제목의 대응, 날짜·수치·마지막 장의 근거를 다시 확인할 것.\n' + reviewHistory.join('\n');
  }
  updateStory(story.id, { status: 'held', draft: J(draft), qa: J({ ...qa, proof: proof?.issues }), hold_reason: `검수 미통과: ${reviewHistory.at(-1)}`.slice(0, 1000) });
  event(story.id, 'qa', '검수 미통과로 보류');
  notify('marking.news 검수 보류', `#${story.id} 자동 검수를 통과하지 못했어요`);
}

const captionOf = d => `${d.caption.trim()}\n\n${d.hashtags.join(' ')}`;

async function stageRender(story) {
  const draft = P(story.draft), g = P(story.gate);
  const outDir = fs.mkdtempSync(path.join(DIRS.out, `${new Date().toISOString().slice(0, 10)}-story-${story.id}-`));
  const files = await renderCards(buildSlides({ draft, gate: g, items: storyItems(story.id) }), { category: draft.category, outDir });
  ok(story.id, { status: 'rendered', render_dir: outDir }, 'render', `카드 ${files.length}장 → ${outDir}`);
}

export function scheduleState(){
  const rows=db.prepare(`SELECT published_at,json_extract(draft,'$.postingSlot') slot
    FROM stories WHERE published_at>=? AND status='published'`).all(new Date(Date.now()-86400000).toISOString());
  return schedule(POLICY.publish,rows);
}

function urgent(story) {
  const t=P(story.triage);
  if(!t?.breaking || !P(story.draft)?.breaking) return false;
  const items=storyItems(story.id).filter(i=>t.same_event_item_ids.includes(i.id) && Date.parse(i.published_at)>=Date.now()-3600000);
  return storyStats(story,items).breaking;
}

function priority(s,state){
  const t=P(s.triage)||{};
  const preferred={'경제·사회':['경제','사회'],'경제·IT·국제':['경제','IT·과학','국제'],'생활 밀착':['생활·문화','사회','경제'],'논쟁·화제':['정치','사회'],'밤에 읽는 뉴스':['생활·문화','IT·과학','스포츠']};
  return (urgent(s)?100:0)+(t.newsworthiness||0)+(preferred[state.topic]?.includes(t.category)?2:0);
}

async function stageUpload(story) {
  const fs = await import('node:fs');
  const files = fs.readdirSync(story.render_dir).filter(f => /^card-\d+\.png$/.test(f)).sort().map(f => path.join(story.render_dir, f));
  const expected = buildSlides({draft:P(story.draft),gate:P(story.gate),items:storyItems(story.id)}).length;
  if (!expected || files.length !== expected || files.some((file, i) =>
      path.basename(file) !== 'card-'+String(i+1).padStart(2,'0')+'.png' || fs.statSync(file).size < 10000))
    throw new Error('카드 누락 또는 순서 오류');
  const urls = await uploadImages(files, `story-${story.id}`);
  ok(story.id, { status: 'uploaded', media_urls: J(urls) }, 'upload', `이미지 ${urls.length}장 공개 URL 준비`);
}
async function stageContainer(story) {
  const cid = await createCarousel(P(story.media_urls), captionOf(P(story.draft)));
  ok(story.id, { status: 'container', container_id: cid }, 'container', `컨테이너 ${cid}`);
}
async function stagePublish(story, slot) {
  try {
    const r = await publish(story.container_id, captionOf(P(story.draft)));
    ok(story.id, { status: 'published', draft:J({...P(story.draft),postingSlot:slot}), media_id: r.id, permalink: r.permalink, published_at: now() }, 'publish', `게시 완료 ${r.permalink}`);
    notify('marking.news 게시', P(story.draft).cover.headline.replace(/\n/g, ' '));
  } catch (e) {
    if (/EXPIRED|expired/.test(e.message)) { updateStory(story.id, { status: 'uploaded', container_id: null }); throw new Error('컨테이너 만료 → 다시 생성'); }
    throw e;
  }
}

const STAGES = { approved: stageWrite, ready: stageRender, rendered: stageUpload, uploaded: stageContainer, container: stagePublish };

export async function advance(story, { publishEnabled = POLICY.publish.auto, stopAfter, manual = false } = {}) {
  for (let guard = 0; guard < 8; guard++) {
    story = getStory(story.id);
    if (!STAGES[story.status]) return story;
    if (stopAfter && story.status === stopAfter) return story;
    if (story.next_attempt_at && Date.parse(story.next_attempt_at) > Date.now()) return story;
    let slot;
    if (['rendered', 'uploaded', 'container'].includes(story.status)) {
      if (!publishEnabled) return story;
      // 멈춤·대기로 오래 묵은 카드는 실시간 뉴스로서 의미가 없으니 올리지 않는다
      const approvedAt = db.prepare(`SELECT MAX(at) t FROM events WHERE story_id=? AND stage IN ('gate','manual')`).get(story.id).t;
      if (!manual && (!Number.isFinite(Date.parse(approvedAt)) || Date.now() - Date.parse(approvedAt) > 2 * 3600e3)) {
        updateStory(story.id, { status: 'held', hold_reason: '승인 후 2시간 넘게 게시 못 함 (낡은 뉴스)' });
        return getStory(story.id);
      }
      if(!manual && fs.existsSync(DIRS.pause)) return story;
      const state=scheduleState();
      slot=dispatch(state,urgent(story));
      if(!slot) return story;
    }
    const stage = story.status;
    try { await STAGES[stage](story,slot); } catch (e) { fail(story, stage, e); return getStory(story.id); }
  }
  return getStory(story.id);
}

// 게시 후 같은 매체에서 정정·바로잡기 기사가 나오면 정정 후보로 알린다
function detectCorrections() {
  const rows = db.prepare(`SELECT title,url FROM items WHERE correction = 1 AND fetched_at >= ?`).all(new Date(Date.now() - 3600e3).toISOString());
  for (const it of rows) {
    const pubs = db.prepare(`SELECT * FROM stories WHERE status='published' AND published_at >= ?`).all(new Date(Date.now() - 7 * 864e5).toISOString());
    for (const s of pubs) {
      const titles = storyItems(s.id).map(i => i.title);
      if (titles.some(t => similarity(t, it.title.replace(/바로잡습니다|정정보도|\[정정\]/g, '')) >= 0.35)
        && !db.prepare('SELECT 1 FROM corrections WHERE story_id=? AND evidence=?').get(s.id, it.url)) {
        db.prepare('INSERT INTO corrections(story_id, created_at, status, evidence) VALUES (?,?,?,?)').run(s.id, now(), 'suspected', it.url);
        notify('marking.news 정정 후보', `#${s.id} 관련 정정 기사: ${it.title.slice(0, 60)}`);
      }
    }
  }
}

export async function tick({ dryRun = false, maxTriage = 6 } = {}) {
  const t0 = Date.now();
  await collect();
  clusterNew();
  mergeStories();
  detectFollowups();
  detectCorrections();
  const publishEnabled = POLICY.publish.auto && !dryRun;
  const state=scheduleState();
  log('schedule', `KST ${state.day} 정규 ${state.regular}/12 속보추가 ${state.extra}/3 · 이번 ${state.due||'-'} 다음 ${state.next} · 간격 대기 ${state.gap}초`);
  // 재시작 시 기존 컨테이너부터 확인하고, 같은 단계에서는 편성에 맞는 기사 우선

  for (const s of db.prepare(`SELECT * FROM stories WHERE status IN (${INFLIGHT.map(() => '?').join(',')}) ORDER BY id`).all(...INFLIGHT).sort((a,b)=>
      INFLIGHT.indexOf(b.status)-INFLIGHT.indexOf(a.status)||priority(b,state)-priority(a,state)||b.id-a.id)) {
    await advance(s, { publishEnabled });
  }
  // 2) 새로 터진 이슈 판단
  // Don't block a prepared slot behind another lengthy non-breaking writing job.
  const hasPrepared = () => !!db.prepare(`SELECT 1 FROM stories
    WHERE status IN ('rendered','uploaded','container') AND next_attempt_at IS NULL
    AND updated_at >= ? LIMIT 1`).get(new Date(Date.now()-7200000).toISOString());
  const pending = scheduleState();
  const cands = candidates({scheduled:!!pending.target})
    .filter(c=>(c.stats.breaking && pending.canExtra) || !!pending.target || dryRun)
    .slice(0, maxTriage);
  for (const { story, stats } of cands) {
    const current = scheduleState();
    if(!dryRun && !current.target && !(current.canExtra && stats.breaking)) continue;
    // Return to launchd between long jobs so prepared cards are dispatched on time.
    if(!dryRun && !stats.breaking && hasPrepared()) continue;
    if(Date.now()-t0 > 100000) break;
    try { await stageTriage(story, stats); } catch (e) { fail(story, 'triage', e); continue; }
    const s = getStory(story.id);
    if (s.status === 'approved') await advance(s, { publishEnabled });
  }
  log('tick', `완료 ${((Date.now() - t0) / 1000).toFixed(1)}초 · 후보 ${cands.length}개`);
}

export function statusReport() {
  const st = db.prepare(`SELECT status, COUNT(*) n FROM stories WHERE updated_at >= ? GROUP BY status`).all(new Date(Date.now() - 864e5).toISOString());
  const src = db.prepare('SELECT * FROM source_health ORDER BY source').all();
  const recent = db.prepare(`SELECT id, status, title, permalink, hold_reason, updated_at FROM stories WHERE status NOT IN ('open','stale') ORDER BY updated_at DESC LIMIT 15`).all();
  const hot = candidates().slice(0, 8).map(c => ({ id: c.story.id, title: c.story.title, ...c.stats }));
  return { stories24h: st, sources: src, recent, hot };
}
export { storyStats };
