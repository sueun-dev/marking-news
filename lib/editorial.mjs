// 편집·법적 원칙. AI 프롬프트에 들어가는 규칙 문장과, 게시 전에 코드로 거르는 검사를 한 곳에 둔다.
import { POLICY } from './env.mjs';

export const kstDate = (d = new Date()) => new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' }).format(d);
export const kstTime = (d = new Date()) => new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
export const kstISODate = (d = new Date()) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(d);

export function electionContext(d = new Date()) {
  const today = kstISODate(d);
  for (const e of POLICY.elections) {
    const ban = new Date(Date.parse(e.date) - 6 * 864e5).toISOString().slice(0, 10);
    if (today >= ban && today <= e.date) return { name: e.name, phase: 'poll_ban', note: `${e.name} 여론조사 결과 공표 금지 기간(공직선거법 제108조, 선거일 전 6일~투표 마감)` };
    if (today >= e.campaign_start && today <= e.date) return { name: e.name, phase: 'campaign', note: `${e.name} 선거운동 기간` };
  }
  return null;
}

export const RULES = `
[정확성·검증]
- 제공된 기사에 있는 사실만 쓴다. 추측·전망을 사실처럼 쓰지 않는다. 숫자·날짜·이름은 기사에 있는 그대로.
- 한 곳만 보도했거나 당국이 확인하지 않은 내용은 반드시 출처를 붙인다: "○○에 따르면", "○○ 발표", "○○ 측은 ~라고 밝혔다".
- 아직 확정되지 않았거나 상황이 진행 중이면 developing=true로 두고 본문에 "확인 중", "추가 확인 필요" 같은 표현을 쓴다.
- 숫자에는 항상 단위를 붙인다(명, 건, 원, %, %포인트, 억 원 등). 날짜는 "12월 11일"처럼 절대 날짜로 쓰고 "어제·오늘·내일"만 단독으로 쓰지 않는다.

[저작권]
- 기사 문장을 그대로 옮기지 않는다. 사실만 뽑아 새 문장으로 짧게 재구성한다. 연속 20자 이상 같은 문장 금지.
- 직접 인용은 꼭 필요할 때 1개까지, 40자 이내, 말한 사람을 밝힌다.

[명예훼손·인권] (한국 언론 관행 기준)
- 피의자·피고인·피해자·미성년자의 실명, 얼굴, 직장·주소 등 신상을 쓰지 않는다. "30대 남성 A씨"처럼 쓴다. 공인이 공적 활동과 관련된 경우만 예외.
- 확정 판결 전에는 "~혐의", "~혐의로 체포·구속", "경찰에 따르면"으로 쓴다. 범인·가해자로 단정하지 않는다.
- 성범죄 보도는 피해자 특정 정보와 범행 묘사를 넣지 않는다.

[자살 보도] (자살보도 권고기준 4.0)
- 제목·해시태그에 '자살' 단어와 방법·도구·장소·동기 단정을 넣지 않는다. 미화·낭만화 금지. 캡션 끝에 상담 안내를 붙인다.

[재난·사고] (재난보도준칙)
- 사상자 수는 반드시 발표 주체를 밝힌다(소방당국에 따르면 등). 원인을 추측하지 않는다. 공포를 키우는 표현 금지. 가능하면 행동요령·공식 안내를 넣는다.

[선거]
- 특정 후보·정당에 유리하거나 불리한 표현 금지, 양쪽 입장을 균형 있게. 여론조사는 조사기관·의뢰자·기간·표본오차를 함께 쓴다.

[문체]
- 중립적인 뉴스 문체(~했다, ~이다). 감탄·과장·낚시 제목 금지. 쉬운 말로, 한 문장에 한 사실.

[해시태그]
- 주제 태그는 사건을 정확히 가리키는 고유 키워드(기관명·정책명·지역명·사건명). 속보면 #속보 포함.
- 피의자·피해자 이름, 혐오·조롱, 이슈와 무관한 인기 태그, 맞팔·좋아요 유도 태그, 띄어쓰기·특수문자 금지. 각 태그는 #으로 시작.
`;

// 자살 방법·도구 묘사 (보도 금지어)
const SUICIDE_METHOD = /번개탄|투신|목을\s*매|수면제|극약|농약|연탄|유서\s*내용|뛰어내/;
// 미성년자·피의자 실명 의심: "홍길동(17)군", "김모(35)씨" 같은 형태
const NAME_WITH_AGE = /[가-힣]{2,4}\s*\(\s*\d{1,2}\s*\)\s*(군|양|씨)/;
const ARREST = /체포|구속|입건|송치|기소|영장/;

export function legalChecks(draft, triage) {
  const errs = [];
  const all = [draft.closing || '', draft.cover.headline, draft.cover.dek, ...draft.body.flatMap(b => [b.title, ...b.points]), draft.caption].join('\n');
  if (NAME_WITH_AGE.test(all)) errs.push('실명+나이 형태가 있음 (피의자·미성년자 신상 노출 위험)');
  if (ARREST.test(all) && !/혐의|따르면|밝혔|발표/.test(all)) errs.push('체포·구속 등 수사 내용에 "~혐의"나 출처 표기가 없음');
  if (triage?.sensitive?.suicide) {
    if (/자살/.test(draft.cover.headline) || draft.hashtags.some(h => /자살/.test(h))) errs.push('자살 보도: 제목·해시태그에 "자살" 사용');
    if (SUICIDE_METHOD.test(all)) errs.push('자살 보도: 방법·도구 묘사');
    if (!/109/.test(draft.caption)) errs.push('자살 보도: 캡션에 상담전화 109 안내 없음');
  }
  const elec = electionContext();
  if (elec?.phase === 'poll_ban' && /여론조사|지지율/.test(all)) errs.push(`${elec.note}: 여론조사 수치 게재 금지`);
  return errs;
}
export const SUICIDE_FOOTER = '\n\n우울감 등 말하기 어려운 고민이 있거나 주변에 이런 어려움을 겪는 가족·지인이 있다면 자살예방 상담전화 ☎109, 정신건강 상담전화 ☎1577-0199에서 24시간 전문가 상담을 받을 수 있습니다.';
