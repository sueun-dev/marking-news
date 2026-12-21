// 이슈 감지 + 검증 게이트
import { db, storyItems } from './db.mjs';
import { POLICY, SOURCE } from './env.mjs';

const D = POLICY.detect, V = POLICY.verify;

export function storyStats(story, items = storyItems(story.id)) {
  const now = Date.now(), windowStart = now - D.window_minutes * 60e3;
  const groups = new Set(), recentGroups = new Set();
  let breaking = false, breakingWire = false, official = false;
  for (const item of items) {
    const src = SOURCE[item.source];
    if (!src || item.source === 'newsis' || (!V.tier3_counts && src.tier > 2)) continue;
    groups.add(src.group);
    if (src.kind === 'official') official = true;
    const time = Date.parse(item.published_at);
    if (!Number.isFinite(time) || time > now) continue;
    if (time >= windowStart) recentGroups.add(src.group);
    if (item.breaking && src.tier <= 2) {
      breaking = true;
      if (src.tier === 1 && src.kind === 'wire') breakingWire = true;
    }
  }
  const ageH = (now - Date.parse(story.first_seen)) / 3600e3;
  return { items: items.length, groups: groups.size, recentGroups: recentGroups.size, breaking, breakingWire, official, ageH, groupNames: [...groups] };
}

// AI 판단 전에 숫자로 거르는 1차 필터: 터진 이슈만 triage로 보낸다
export function candidates({scheduled=false}={}) {
  const rows = db.prepare(`SELECT * FROM stories WHERE status = 'open' AND updated_at >= ?`)
    .all(new Date(Date.now() - 3 * 3600e3).toISOString());
  const out = [];
  const statsItems=db.prepare('SELECT source,published_at,breaking FROM items WHERE story_id=? ORDER BY published_at');
  for (const s of rows) {
    if (s.next_attempt_at && Date.parse(s.next_attempt_at)>Date.now()) continue;
    const st = storyStats(s,statsItems.all(s.id));
    if (!s.parent_id && st.ageH > D.max_story_age_hours) { db.prepare(`UPDATE stories SET status='stale' WHERE id=?`).run(s.id); continue; }
    const hot = (scheduled && st.groups>=2 && st.recentGroups>=1) || (st.breaking) || st.recentGroups >= D.min_groups_for_issue || st.official || (s.parent_id && st.groups >= 2);
    if (!hot) continue;
    if (s.triage_count >= D.max_triages_per_story) continue;
    if (s.triage_count > 0 && st.groups - s.groups_at_triage < D.retriage_after_new_groups && !(st.breaking && !JSON.parse(s.triage || '{}').breaking)) continue;
    out.push({ story: s, stats: st });
  }
  // 많이 보도된 순, 속보 우선
  return out.sort((a, b) => (b.stats.breaking - a.stats.breaking) || (b.stats.groups - a.stats.groups));
}

// 게시 가능한지: 출처 수·종류 규칙
export function verify(story, triage, items = storyItems(story.id)) {
  const keep = new Set(triage.same_event_item_ids || []);
  // AI에 안 보여준(llm:none) 소스 기사는 제목 유사도로 이미 묶인 것으로 인정
  const confirmed = items.filter(i => i.source !== 'newsis' && (keep.has(i.id) || SOURCE[i.source]?.llm === 'none'));
  const usable = confirmed.filter(i => V.tier3_counts || SOURCE[i.source].tier <= 2);
  const groups = [...new Set(usable.map(i => SOURCE[i.source].group))];
  const types = triage.types || [];
  const needsCross = types.some(t => V.cross_check_types.includes(t)) || triage.has_numbers;
  const result = { groups, needsCross, types, confirmedItemIds: confirmed.map(i => i.id) };

  if (!usable.length) return { ...result, pass: false, wait: false, reason: '1·2티어 출처 없음 (3티어 단독 게시 금지)' };
  if (groups.length >= V.min_independent_groups_for_cross) return { ...result, pass: true, mode: 'cross', reason: `서로 다른 ${groups.length}곳 교차확인` };
  if (needsCross) return { ...result, pass: false, wait: true, reason: `교차확인 필요(${types.join(',') || '수치'}) — 현재 ${groups.length}곳` };
  const single = usable.find(i => V.single_source_ok_kinds.includes(SOURCE[i.source].kind)
    || (V.single_source_ok_breaking_wire && i.breaking && SOURCE[i.source].tier === 1 && SOURCE[i.source].kind === 'wire'));
  if (single) return { ...result, pass: true, mode: 'single', reason: `1차 출처 단독(${SOURCE[single.source].name})` };
  return { ...result, pass: false, wait: true, reason: '단일 출처이고 공식 발표·통신사 속보가 아님' };
}
