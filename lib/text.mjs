// 한국어 제목 비교용 정규화·유사도
const STRIP = /\[[^\]]{1,12}\]|\([^)]{1,12}\)|【[^】]*】|<[^>]*>|["'“”‘’…·,.!?:;~\-–—|/]/g;
const STOP = new Set(['속보', '단독', '종합', '1보', '2보', '3보', '영상', '포토', '사진', '그래픽', '오늘', '내일', '어제', '관련', '이번', '위해', '대해', '것으로', '했다', '한다', '있다', '없다', '밝혀', '발표', '전망', '이유', '현장', '기자', '뉴스']);

export function normTitle(t) {
  return String(t).replace(STRIP, ' ').replace(/\s+/g, ' ').trim();
}
export function words(t) {
  return new Set(normTitle(t).split(' ')
    .map(w => w.replace(/(은|는|이|가|을|를|의|에|에서|으로|로|와|과|도|만|까지|부터|에게|께|서)$/, ''))
    .filter(w => w.length >= 2 && !STOP.has(w)));
}
export function bigrams(t) {
  const s = normTitle(t).replace(/\s/g, '');
  const g = new Set();
  for (let i = 0; i < s.length - 1; i++) g.add(s.slice(i, i + 2));
  return g;
}
const inter = (a, b) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n; };
export function similarity(a, b) {
  const ba = bigrams(a), bb = bigrams(b), wa = words(a), wb = words(b);
  const dice = ba.size + bb.size ? (2 * inter(ba, bb)) / (ba.size + bb.size) : 0;
  const wo = Math.min(wa.size, wb.size) ? inter(wa, wb) / Math.min(wa.size, wb.size) : 0;
  return 0.55 * dice + 0.45 * wo;
}
// 숫자 비교용: 1만2000 → 12000, 3,400 → 3400
export function numbersIn(text) {
  const out = [];
  const re = /(\d[\d,]*(?:\.\d+)?)(\s*(?:조|억|만|천))?/g;
  for (const m of String(text).matchAll(re)) {
    const n = m[1].replace(/,/g, '');
    if (n.length < 1) continue;
    out.push(n + (m[2] ? m[2].trim() : ''));
  }
  return out;
}
export const digitsOnly = s => String(s).replace(/[^\d.]/g, '');
