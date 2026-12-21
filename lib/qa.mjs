// 게시 전 최종 검수 체크리스트 (코드로 하는 부분). 하나라도 error면 다시 쓰거나 보류.
import { POLICY, SOURCE } from './env.mjs';
import { numbersIn, digitsOnly } from './text.mjs';
import { legalChecks } from './editorial.mjs';

const UNIT_AFTER = /^\s*(명|건|점|원|달러|엔|위안|유로|%|％|%포인트|퍼센트|배|개|곳|채|대|척|가구|세대|시|분|초|일|주|개월|년|월|차|회|번|위|kg|t|톤|㎞|km|m|㎜|mm|cm|도|℃|만|억|조|천|살|세|층|호|bp|선|석|표|명분|마리|그루|가지|단계|등급|포인트|p|년도|학년|기|조원|억원|만원|천원|개국|개사|종|편|건수|헥타르|ha|㎡|평|GW|MW|kW|GB|TB|nm)/i;

export function lengthChecks(d) {
  const e = [];
  const P = POLICY.publish;
  const total = d.body.length + 2;
  if (d.cover.art) {
    const end=(d.closing||'').trim().split('\n');
    if(end.length!==2 || end.some(l=>!l.trim() || l.length>12) || /출처|뉴시스/.test(d.closing)) e.push('마지막 문구는 두 줄, 각 12자 이내. 출처 자동 표기');
    if(d.closing?.replace(/\s/g,'')===d.cover.headline.replace(/\s/g,'')) e.push('마지막 문구가 표지와 동일함');
    const lines=d.cover.headline.split('\n');
    if(lines.length!==2 || lines.some(l=>!l.trim()||l.length>11)) e.push('표지는 두 줄, 각 11자 이하');
    if(d.cover.kicker.length>10 || d.cover.dek.length>36 || /[\r\n]/.test(d.cover.dek+d.cover.kicker)) e.push('표지 꼬리표 10자, 부제 36자 이하 한 줄로 입력');
    if(!d.body[0]?.title.trim() || /[?？]$/.test(d.body[0].title.trim()) || lines.includes(d.body[0].title)) e.push('두 번째 장 제목에 답을 명시');
    for(const b of d.body) if(b.title.length>18 || b.points.length>3 || b.points.join('').length>90 || b.points.some(p=>p.length>48) || /[\r\n]/.test(b.title+b.points.join(''))) e.push('제목 18자, 본문 3문장 각 48자, 총 90자 이내');
  }
  if (total < P.slides_min || total > P.slides_max) e.push(`슬라이드 ${total}장 (3~5장이어야 함)`);
  if (d.breaking && total > P.slides_breaking_max) e.push(`속보인데 ${total}장 (최대 3장)`);
  if (d.cover.headline.replace(/\n/g, '').length > 36) e.push(`표지 제목이 너무 김 (${d.cover.headline.length}자)`);
  if ((d.cover.headline.match(/\n/g) || []).length > 1) e.push('표지 제목 줄바꿈 2번 이상');
  if (d.cover.dek.length > 70) e.push('표지 부제가 너무 김');
  d.body.forEach((b, i) => {
    if (b.title.length > 26) e.push(`본문${i + 1} 소제목이 너무 김`);
    if (!b.points.length || b.points.length > 4) e.push(`본문${i + 1} 항목 수 ${b.points.length} (1~4개)`);
    b.points.forEach((p, j) => { if (p.length > 80) e.push(`본문${i + 1}-${j + 1} 문장이 너무 김 (${p.length}자)`); });
  });
  return e;
}

export function textChecks(d) {
  const e = [];
  const texts = [d.closing || '', d.cover.headline, d.cover.dek, ...d.body.flatMap(b => [b.title, ...b.points]), d.caption];
  for (const t of texts) {
    if (/ {2,}/.test(t)) e.push(`이중 공백: "${t.slice(0, 30)}"`);
    if (/(\b[가-힣]{2,}\b) \1/.test(t)) e.push(`단어 반복: "${t.slice(0, 30)}"`);
    for (const [o, c] of [['(', ')'], ['[', ']'], ['“', '”'], ['‘', '’']]) if (t.split(o).length !== t.split(c).length) e.push(`괄호·따옴표 짝이 안 맞음: "${t.slice(0, 30)}"`);
    if ((t.match(/"/g) || []).length % 2) e.push(`따옴표 짝이 안 맞음: "${t.slice(0, 30)}"`);
    if (/(^|[^가-힣])(어제|오늘|내일|그저께|모레)([^가-힣]|$)/.test(t) && !/\d+월\s*\d+일/.test(t)) e.push(`상대 날짜만 사용: "${t.slice(0, 30)}"`);
  }
  // 숫자 단위 (본문·표지)
  for (const t of texts.slice(0, -1)) {
    for (const m of t.matchAll(/\d[\d,.]*/g)) {
      const after = t.slice(m.index + m[0].length);
      const before = t.slice(0, m.index);
      if (/^\d{1,2}$/.test(m[0]) && /[A-Za-z가-힣]-?$/.test(before)) continue; // G7, K-9, 3분기 같은 고유명
      if (!UNIT_AFTER.test(after) && !/[A-Za-z]$/.test(before)) e.push(`숫자 "${m[0]}" 뒤에 단위가 없음: "${t.slice(Math.max(0, m.index - 10), m.index + 15)}"`);
    }
  }
  // 날짜: 기사에 없는 미래 날짜를 '확정'처럼 쓰지 않았는지 (월/일 형식이 실제 달력에 있는지)
  for (const t of texts) for (const m of t.matchAll(/(\d{1,2})월\s*(\d{1,2})일/g)) {
    const mo = +m[1], da = +m[2];
    if (mo < 1 || mo > 12 || da < 1 || da > [0,31,29,31,30,31,30,31,31,30,31,30,31][mo]) e.push(`잘못된 날짜: ${m[0]}`);
  }
  return e;
}

// 원고의 숫자가 기사에 실제로 있는지 + 교차확인이 필요한 이슈면 2곳 이상에서 나오거나 출처가 붙었는지
export function numberChecks(d, items, gate) {
  const e = [];

  const corpus = items.map(i => `${i.title} ${SOURCE[i.source]?.llm === 'full' ? i.summary || '' : ''}`).join(' ');
  const corpusDigits = new Set(numbersIn(corpus).map(digitsOnly));
  const texts = [d.closing || '', d.cover.headline, d.cover.dek, ...d.body.flatMap(b => b.points)];
  for (const t of texts) for (const m of t.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    const dg = digitsOnly(m[0]);
    const after = t.slice(m.index + m[0].length);
    if (dg.length < 2 || /^(19|20)\d\d$/.test(dg)) continue; // 연도, 한 자리
    if (/^\s*(월|일|시|분|년|요일)/.test(after)) continue;     // 날짜·시각은 textChecks에서 본다
    if (!corpusDigits.has(dg)) e.push(`기사에서 찾을 수 없는 숫자: ${m[0]} ("${t.slice(0, 30)}")`);
  }
  // 교차확인이 필요한 이슈: 각 수치가 서로 다른 매체 2곳 이상 기사에 있거나, 문장에 출처가 붙어 있어야 한다
  if (gate.needsCross) {
    const groupText = new Map();
    for (const i of items) { const g = SOURCE[i.source]?.group; if (g) groupText.set(g, (groupText.get(g) || '') + ' ' + i.title + ' ' + (i.summary || '')); }
    const groupDigits = [...groupText.values()].map(t => new Set(numbersIn(t).map(digitsOnly)));
    const ATTR = /따르면|밝혔|발표|집계|추산|잠정|설명했|전했|분석|보도|[가-힣]+(부|청|처|원|위원회|은행|당국|경찰|소방)(는|은|가|이)\s/;
    for (const t of texts) {
      if (ATTR.test(t)) continue;
      for (const m of t.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
        const dg = digitsOnly(m[0]);
        const after = t.slice(m.index + m[0].length);
        if (dg.length < 2 && !/^\s*(명|건)/.test(after)) continue;
        if (/^(19|20)\d\d$/.test(dg) || /^\s*(월|일|시|분|년|요일)/.test(after)) continue;
        const n = groupDigits.filter(s => s.has(dg)).length;
        if (n < 2) { e.push(`"${m[0]}"는 1곳에서만 확인된 수치인데 문장에 출처가 없음 → "○○에 따르면"을 붙이거나 빼기: "${t.slice(0, 40)}"`); break; }
      }
    }
  }
  return e;
}

// 원문 베끼기: 원고와 기사 사이에 N자 이상 같은 구간이 있는지
export function copyChecks(d, items) {
  const e = [];
  const N = POLICY.copy.max_verbatim_chars;
  const norm = s => String(s).replace(/\s+/g, '');
  const src = items.map(i => norm(`${i.title}${i.summary || ''}`));
  const quotes = d.quotes.map(q => norm(q.text));
  const texts = [d.closing || '', d.cover.dek, ...d.body.flatMap(b => b.points), d.caption];
  for (const t of texts) {
    const s = norm(t);
    for (let i = 0; i + N <= s.length; i += 4) {
      const piece = s.slice(i, i + N);
      if (quotes.some(q => q.includes(piece))) continue;
      if ((piece.match(/[가-힣]/g) || []).length < 16) continue; // 숫자·단위 나열은 사실 표기라 제외
      if (src.some(x => x.includes(piece))) { e.push(`기사 문장을 그대로 옮김: "${t.slice(0, 40)}…"`); break; }
    }
  }
  if (d.quotes.length > POLICY.copy.max_direct_quotes) e.push(`직접 인용 ${d.quotes.length}개 (최대 ${POLICY.copy.max_direct_quotes}개)`);
  d.quotes.forEach(q => { if (q.text.length > POLICY.copy.max_quote_chars) e.push(`인용이 너무 김 (${q.text.length}자)`); });
  return e;
}

export function hashtagChecks(d) {
  const H = POLICY.hashtags, e = [];
  const tags = d.hashtags;
  if (tags.length < H.min || tags.length > H.max) e.push(`해시태그 ${tags.length}개 (${H.min}~${H.max}개)`);
  for (const t of tags) {
    if (!/^#[0-9A-Za-z가-힣_]+$/.test(t)) e.push(`해시태그 형식 오류: ${t}`);
    if (H.banned.includes(t)) e.push(`금지 해시태그: ${t}`);
  }
  if (new Set(tags).size !== tags.length) e.push('해시태그 중복');
  if (!tags.includes(POLICY.brand.tag)) e.push(`브랜드 태그 ${POLICY.brand.tag} 없음`);
  if (!tags.includes(POLICY.categories[d.category].tag)) e.push(`분야 태그 ${POLICY.categories[d.category].tag} 없음`);
  if (d.breaking && !tags.includes('#속보')) e.push('속보인데 #속보 없음');
  return e;
}

export function sourceChecks(d, items) {
  const e = [];
  if (!/출처\s*[:：]/.test(d.caption)) e.push('캡션에 "출처:" 줄이 없음');
  const used = items.filter(i => d.used_item_ids.includes(i.id));
  if (d.used_item_ids.some(id=>!used.some(i=>i.id===id)) || /뉴시스/.test(JSON.stringify(d))) e.push('사용 불가 매체 또는 알 수 없는 출처');
  if (!used.length) e.push('사용한 기사(used_item_ids)가 비어 있음');
  for (const i of used) if (!d.caption.includes(SOURCE[i.source].name.replace(/ 뉴스$/, ''))) { e.push(`캡션 출처에 ${SOURCE[i.source].name} 빠짐`); break; }
  return e;
}

export function runQA({ draft, items, gate, triage }) {
  const verified = new Set(gate.confirmedItemIds);
  items=items.filter(i=>i.source!=='newsis' && SOURCE[i.source] && verified.has(i.id));
  const checks = {
    '슬라이드·글자 수': lengthChecks(draft),
    '오탈자·형식·날짜': textChecks(draft),
    '숫자 단위·출처': numberChecks(draft, items, gate),
    '저작권(베끼기·인용)': copyChecks(draft, items),
    '해시태그': hashtagChecks(draft),
    '출처 표기': sourceChecks(draft, items),
    '법적 위험': legalChecks(draft, triage),
  };
  const errors = Object.entries(checks).flatMap(([k, v]) => v.map(x => `[${k}] ${x}`));
  return { ok: !errors.length, checks, errors };
}
