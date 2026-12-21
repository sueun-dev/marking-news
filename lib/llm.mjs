import {generate as ask} from './codex-news.mjs';
import { z } from 'zod';

import { POLICY, SOURCE } from './env.mjs';
import { RULES, kstDate, kstTime, electionContext } from './editorial.mjs';

const L = POLICY.llm;
const CATS = Object.keys(POLICY.categories);

// AI에 넘길 기사 묶음. 소스별 llm 설정(none/title/full)을 지킨다.
export function packItems(items) {
  return items.filter(i => i.source !== 'newsis' && SOURCE[i.source] && SOURCE[i.source].llm !== 'none').map(i => {
    const s = SOURCE[i.source];
    const time = i.published_at ? kstTime(new Date(i.published_at)) : '';
    const body = s.llm === 'full' && i.summary ? `\n  요약: ${i.summary.slice(0, 1200)}` : '';
    return `- [id ${i.id}] ${s.name}(${s.tier}티어) ${time} | ${i.title}${body}`;
  }).join('\n');
}

const Triage = z.object({
  same_event_item_ids: z.array(z.number().int()).describe('같은 사건을 다룬 기사 id만. 다른 사건이 섞였으면 빼기'),
  event_summary: z.string().describe('무슨 일인지 한 문장'),
  newsworthiness: z.number().int().describe('1~10. 한국 일반 독자에게 지금 바로 알릴 가치'),
  breaking: z.boolean(),
  category: z.enum(CATS),
  types: z.array(z.enum(['official', 'incident', 'person', 'numbers', 'policy', 'market', 'politics', 'international', 'tech', 'other'])),
  has_numbers: z.boolean().describe('핵심 내용에 사상자·금액·비율 등 수치가 들어가는지'),
  sensitive: z.object({ suicide: z.boolean(), minor: z.boolean(), sexual_crime: z.boolean(), suspect: z.boolean(), election: z.boolean(), disaster: z.boolean() }),
  is_new_development: z.boolean().describe('후속 판단일 때, 이전 게시물 이후 새로운 사실이 있는지. 후속이 아니면 true'),
  reason: z.string(),
});

export async function triage(items, parent) {
  const system = `너는 한국 뉴스 인스타그램 계정 ${POLICY.brand.handle}의 데스크다. 오늘은 ${kstDate()}이다. 이슈가 터지면 바로 올리는 계정이라, 지금 올릴 만큼 중요한 이슈인지 판단한다. 연예 가십·광고성·단순 칼럼·지역 단신은 낮게, 전국적 영향이 큰 사건·정책·경제지표·재난·국제 큰 사건은 높게 준다.`;
  const user = `${parent ? `[이전 게시물 #${parent.id}]\n${parent.summary}\n\n이번 묶음이 위 게시물 이후 새로운 전개인지도 판단해.\n\n` : ''}[기사 묶음]\n${packItems(items)}`;
  return ask({ system, user, schema: Triage, effort: L.triage_effort, maxTokens: 4000 });
}

const Draft = z.object({
  category: z.enum(CATS),
  breaking: z.boolean(),
  developing: z.boolean().describe('상황이 진행 중이거나 일부가 미확인이면 true → 카드에 "확인 중" 표시'),
  closing: z.string().describe('마지막에 꽂히는 두 줄. 줄당 12자 이내. 출처는 자동 표시'),
  cover: z.object({
    art: z.enum(['gift','taxi','turn','money','quote','question']).describe('실제 소재가 선물, 택시, 우회전, 금액, 인용인 경우에만 해당 그림. 그 외 question'),
    kicker: z.string().describe('2~6자 꼬리표. 예: 속보, 정리, 후속, 발표'),
    headline: z.string().describe('첫 줄에 상황, 둘째 줄에 반전 또는 의문. 정확히 두 줄, 각 11자 이내'),
    dek: z.string().describe('답을 남기는 한 문장. 36자 이내'),
  }),
  body: z.array(z.object({
    title: z.string().describe('슬라이드 소제목 22자 이내'),
    points: z.array(z.string()).describe('1~4개, 각 70자 이내 문장'),
  })).describe('본문 슬라이드 1~3장'),
  key_numbers: z.array(z.object({ value: z.string(), source_item_ids: z.array(z.number().int()) })).describe('본문에 쓴 모든 수치와 그 수치가 나온 기사 id'),
  quotes: z.array(z.object({ text: z.string(), speaker: z.string() })),
  used_item_ids: z.array(z.number().int()),
  caption: z.string().describe('인스타 캡션 본문(해시태그 제외). 3~6문장 요약 + 마지막 줄 "출처: 매체명, 매체명"'),
  hashtags: z.array(z.string()),
});

export async function write({ items, triage: t, gate, parent, feedback }) {
  const elec = electionContext();
  const maxBody = t.breaking ? POLICY.publish.slides_breaking_max - 2 : POLICY.publish.slides_max - 2;
  const system = `너는 한국 뉴스 카드 계정 ${POLICY.brand.handle}의 기자다. 오늘은 ${kstDate()}, 지금 ${kstTime()}(KST).
카드는 표지 1장 + 본문 ${t.breaking ? '1장(속보는 총 3장)' : `1~${maxBody}장`} + 마지막 장 1장으로 구성된다. closing은 매번 직접 작성한다. 내용이 짧으면 본문 1장으로 끝낸다.
${RULES}
[전체 편집] 스크롤을 멈출 만큼 도발적인 첫 두 줄, 바로 답하는 두 번째 장, 예상 밖의 구체적 결과가 하나씩 있는 후속 장으로 쓴다. 사건의 가장 센 사실을 끝까지 살리되 설명은 짧고 건조하게. 캡션 첫 문장에도 그 사실을 담고 이어서 범위와 조건을 정확히 쓴다.
[제목 경쟁] 본문에서 가장 뜻밖인 답을 먼저 고른다. 독자에게 닥칠 손해, 상식이 뒤집히는 장면, 뒤늦게 드러난 대상, 짧은 질문, 실제 말과 행동의 모순 중 근거 있는 각도로 서로 다른 제목 5개를 내부에서 비교한다. '내가 저 상황이면?'이라는 질문이 가장 강하게 남는 한 개만 출력한다. 아무 기사에나 붙는 충격·경악·대박·이것·난리 났다 같은 말은 탈락이다.
[표지] 첫 줄은 독자가 해본 구체적 행동이나 장면, 둘째 줄은 그 행동과 충돌하는 대가·금액·반전이다. 부제 없이도 손이 멈춰야 한다. 당사자의 말투와 짧은 질문을 허용하되 인용부호는 실제 발언에만 쓴다. 제목 두 줄 각 11자 이하, 꼬리표 10자 이하. 부제 36자 이내로 사건의 범위를 좁히고 궁금한 답 하나를 남긴다. 질문을 두 번 반복하지 않는다. 혐의·검토·적용 대상과 긴급 안전 정보는 숨기지 않는다. 피해를 과장하거나 모든 독자가 피해자처럼 읽히게 쓰지 않는다.
[본문] 첫 본문 제목은 표지의 답 그 자체다. 이후 제목도 돈·행동·반전·차이를 구체적으로 명시한다. 매 장 새 사실 하나에 집중한다. '답은', '더 알아보기', 감탄사, 감정 유도, 독자 훈계, 중복 설명은 빼라. 짧고 정확한 평서문을 쓴다. 조건과 예외를 같은 장에 붙인다. 제목 18자 이하, 문장 1~3개 각 48자 이하, 장당 총 90자 이내. 출처에는 실제 사용한 매체명만 자동 표시된다. 본문에 별도 출처 안내 장을 만들지 마라. 사용 기사 ID는 실제 인용·참고한 핵심 매체 5곳 이내로 제한한다.
${elec ? `[지금은 ${elec.note}]` : ''}
[마지막 장 closing] 표지보다 더 날카로운 두 줄로 끝낸다. 첫 줄은 일상적 행동이나 예상, 다음 줄은 그 대가·역설을 짧게 터뜨린다. 본문에서 가장 의외인 두 사실을 충돌시키거나 독자가 직접 선택해야 하는 구체적인 질문으로 끝낸다. 반말과 짧은 구어체 허용. 제목 재탕, 교훈, 훈계, 상투적인 '여러분의 생각은?', 팔로우 유도, 근거 없는 비난은 금지. 아직 안 밝힌 사실이나 숫자를 마지막에 만들어내지 않는다. 피해자나 위험을 조롱하지 않는다. 정확히 두 줄, 각 12자 이하. 매체명과 출처 표시는 넣지 않는다.
[검수 전 점검] 날짜를 물었으면 두 번째 장 제목에 월·일까지, 대상을 물었으면 대상 자체를 써라. 숫자를 비교할 때는 연체액·연체율처럼 다른 지표를 구별하고, 자료에 있는 집계 대상과 두 시점을 같은 장에 표시한다. 비교 시점이나 범위를 모르면 그 수치는 사용하지 말고 다른 확인된 사실로 각도를 바꾼다. 올해·작년 대신 자료의 발행 연도를 기준으로 연도를 직접 쓴다. 마지막 문구도 카드 한 장만 보고 범위를 오해할 수 없는지 확인한다. 고친 부분은 다음 수정 때 유지한다.
[수치 규칙] 숫자는 서로 다른 매체 2곳 이상에 나온 것만 출처 없이 쓴다. 1곳에서만 나온 숫자는 그 문장에 "○○에 따르면"을 붙이거나 빼라. 핵심이 아닌 숫자는 넣지 마라.
[해시태그] ${POLICY.brand.tag}와 분야 태그는 시스템이 붙이니 주제 태그만 4~6개 써라.`;
  const user = `${parent ? `[이전 게시물 — 이번은 후속 보도다. 새로 바뀐 점 위주로]\n${parent.summary}\n\n` : ''}[판단]\n${t.event_summary} / 분야 ${t.category} / 유형 ${t.types.join(',')} / 검증: ${gate.reason}${gate.mode === 'single' ? ' → 단일 출처이므로 모든 사실에 출처를 붙이고 developing=true' : ''}

[기사 묶음]
${packItems(items.filter(i => t.same_event_item_ids.includes(i.id)))}
${feedback ? `\n[이전 원고의 문제 — 반드시 고쳐서 다시 써]\n${feedback}` : ''}`;
  const d = await ask({ system, user, schema: Draft, effort: L.write_effort });
  d.body = d.body.slice(0, maxBody);
  // 필수 해시태그(브랜드·분야·속보)는 코드가 채운다
  const must = [POLICY.brand.tag, POLICY.categories[d.category].tag, ...(d.breaking ? ['#속보'] : [])];
  const tags = [...must, ...d.hashtags.map(h => '#' + h.replace(/^#+/, '').replace(/\s+/g, ''))];
  d.hashtags = [...new Set(tags)].filter(h => !POLICY.hashtags.banned.includes(h)).slice(0, POLICY.hashtags.max);
  return d;
}

const Proof = z.object({
  issues: z.array(z.object({
    where: z.string(),
    problem: z.string(),
    fix: z.string(),
    severity: z.enum(['error', 'warn']).describe('error=게시 불가(오탈자, 사실 불일치, 단위 누락, 날짜 오류, 법적 위험, 출처 누락, 원문 베끼기)'),
  })),
});
export async function proofread({ draft, items }) {
  const system = `너는 한국 뉴스 교열·법무 데스크다. 오늘은 ${kstDate()}. 원고를 기사 묶음과 대조해 문제를 찾는다. 오탈자·띄어쓰기, 기사와 다른 사실·숫자, 단위 누락, 날짜 오류(상대 날짜, 요일 불일치), 출처 표기 누락, 명예훼손·신상 노출, 기사 문장 베끼기, 편향 표현을 본다. 문제가 없으면 issues를 비운다. 제목·부제에서 오해를 유발하는 조건 누락, 두 번째 장 제목이 표지에 답하지 않는 경우, 답을 표지에서 불필요하게 다 밝힌 경우는 error. 긴급 안전 정보는 예외. 질문·구어체 제목 허용. 단순 발표문을 옮긴 표지, 아무 사건에나 붙는 자극어만 있는 표지, 본문에 없는 손해나 반전을 암시하는 제목은 error로 구체적인 대안을 제안한다. 재난과 긴급 공지는 정확한 전달이 우선이다. 문체만 자극적인 본문은 담백하게 고치도록 한다. 숫자나 인용과 적용 조건은 별도로 대조한다. closing에 본문에 없는 사실, 조건을 지운 단정, 제목 복사, 공허한 참여 유도가 있으면 error. 날카로운 구어체는 허용한다. 사소한 문체 취향은 warn.\n${RULES}`;
  const user = `[원고]\n${JSON.stringify(draft, null, 1)}\n\n[기사 묶음]\n${packItems(items)}`;
  return ask({ system, user, schema: Proof, effort: L.proof_effort, maxTokens: 8000 });
}
