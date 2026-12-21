import {SOURCE,POLICY} from './env.mjs';
import {kstISODate} from './editorial.mjs';
const e=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const ink='#101116';
export const tones={gift:'#FF6654',taxi:'#FFDA38',turn:'#C4FA48',question:'#92BBFF',money:'#6CE5AE',quote:'#F99ACB'};
export function art(kind){
 const motifs={
 gift:`<g transform="rotate(-10 475 200)" stroke-width="13" stroke="${ink}" stroke-linejoin="round"><path d="M320 148C127 -54 429 -4 449 140C533 -42 766 45 557 155" fill="#FFF9EC"/><rect x="200" y="168" width="496" height="215" fill="#FFF9EC"/><path fill="currentColor" d="M395 165h100v219H395z"/><rect x="168" y="120" width="555" height="91" fill="#FFF9EC"/><path fill="currentColor" d="M395 122h100v88H395z"/></g><g transform="rotate(9 665 278)"><rect x="482" y="223" width="357" height="122" rx="17" fill="${ink}"/><text x="660" y="329" font-size="121" text-anchor="middle" fill="white" font-family="Arial" font-weight="900">****</text></g>`,
 taxi:`<path fill="${ink}" d="M25 210h210l-40 24H5zm45 65h125l-20 24H50zm10 65h91l-20 22H65z"/><g stroke="${ink}" stroke-width="14" stroke-linejoin="round"><path d="M369 102L393 43h154l23 59" fill="white"/><path fill="#fffdf0" d="M172 305l21-123 91-25 63-70h277l100 100 105 29 41 95-36 34H185Z"/><path fill="${ink}" d="M351 121h110v70H282zm152 0h106l71 70H503Z"/><path d="M205 248H845" stroke-width="26" stroke-dasharray="27 26"/>${[307,727].map(cx=>`<circle cx="${cx}" cy="335" r="70"/><circle cx="${cx}" cy="335" r="29" fill="white"/>`).join('')}</g><text x="470" y="78" font-size="35" font-weight="900" text-anchor="middle">TAXI</text>`,
 turn:`<path d="M525 409V210Q525 130 601 130h190" stroke="${ink}" stroke-width="83" fill="none"/><path d="M700 0L910 130 700 260Z"/><g transform="rotate(-8 254 209)"><rect x="168" y="14" width="178" height="394" rx="79"/>${['#FF4F36','#44474c','#44474c'].map((c,i)=>`<circle fill="${c}" cx="257" cy="${95+117*i}" r="49"/>`).join('')}</g>`,
 question:'<text x="460" y="370" font-size="470" text-anchor="middle" transform="rotate(-9 460 210)">?!</text>',
 money:'<text x="460" y="365" font-size="435" text-anchor="middle" transform="rotate(-8 460 210)">₩</text>',
 quote:'<path d="M120 50H790V310H440L290 405V310H120Z"/><text x="455" y="242" font-size="190" text-anchor="middle" fill="white">···</text>'};
 return `<svg viewBox="0 0 920 435" fill="${ink}" style="width:100%;height:100%">${motifs[kind]||motifs.question}</svg>`;
}
function fit(s,max){
 const w=[...s].reduce((n,c)=>n+(/[ -~]/.test(c)?.6:1),0);
 return Math.min(max,Math.floor(920/Math.max(1,w)));
}
export function featureSlides({draft:d,items,gate,createdAt}){
 const c=d.cover,a=tones[c.art]||tones.question,n=d.body.length+2;
 const date=kstISODate(createdAt).replaceAll('-','.');
 const css=`<style>
 .sheet{position:absolute;inset:0;background:${ink};color:#fcfaf2;display:flex;flex-direction:column;padding:60px 74px 64px;font:700 36px "Apple SD Gothic Neo",sans-serif;letter-spacing:-.04em;word-break:keep-all}
 .sheet.light{background:${a};color:${ink}}
 .mast,.base{display:flex;align-items:center;justify-content:space-between}
 .mast{font-size:33px;padding-bottom:22px;border-bottom:4px solid}
 .brand{font:1000 47px Arial;letter-spacing:-3px}
 .base{margin-top:auto;border-top:3px solid;padding-top:22px;font-size:32px}
 .base b{font:900 36px Arial}
 .drawing{height:403px;margin:28px 0 20px;color:${a}}
 .label{font-size:35px;align-self:flex-start;padding:9px 19px;background:${ink};color:${a};margin-bottom:25px}
 .big{font-weight:900;line-height:1.09;letter-spacing:-.065em;white-space:nowrap;-webkit-text-stroke:2px}
 .deck{margin-top:34px;font-size:43px;line-height:1.32;font-weight:800}
 .section{color:${a};margin:105px 0 32px;width:82px;height:10px;background:currentColor}
 .answer{text-wrap:balance;font-size:93px;line-height:1.13;font-weight:900;letter-spacing:-.06em;color:${a};-webkit-text-stroke:1px}
 .detail{text-wrap:pretty;font-size:49px;line-height:1.47;padding:40px 0;font-weight:600;border-top:2px solid #54545a}
 .copy{margin-top:78px}
 </style>`;
 const wrap=(k,html)=>css+`<div class="sheet ${k===1?'light':''}"><div class="mast"><span class="brand">${e(POLICY.brand.handle)}</span><span>${e(d.category)}　/　${date}</span></div>${html}<div class="base"><b>0${k} / 0${n}</b><span>→</span></div></div>`;
 const slides=[wrap(1,`<div class="drawing">${art(c.art)}</div><div class="label">${d.breaking?'속보 · ':''}${e(c.kicker)}${d.developing?' · 확인 중':''}</div>${c.headline.split('\n').map(l=>`<div class="big" style="font-size:${fit(l,149)}px">${e(l)}</div>`).join('')}<div class="deck">${e(c.dek)}</div>`)];
 d.body.forEach((b,i)=>slides.push(wrap(i+2,`<div class="section"></div><div class="answer" style="font-size:${Math.max(72,fit(b.title,93))}px">${e(b.title).replace(/(\d+[만억천]?) (원|명|점|개월)/g,'$1&nbsp;$2')}</div><div class="copy">${b.points.map(p=>`<div class="detail">${e(p).replace(/(\d+[만억천]?) (원|명|점|개월)/g,'$1&nbsp;$2')}</div>`).join('')}</div>`)));
 slides.push(sourceSlide(d,items,gate));
 return slides;
}

export function sourceSlide(draft,items,gate){
 const ids=new Set(draft.used_item_ids?.length ? draft.used_item_ids : gate.confirmedItemIds);
 const names=[...new Set(items.filter(i=>ids.has(i.id)).map(i=>SOURCE[i.source]?.name).filter(Boolean))];
 if(!names.length) throw new Error('참고 매체가 없습니다');
 const lines=(draft.closing || draft.body.at(-1)?.title || draft.cover.headline).trim().split('\n');
 const accent=tones[draft.cover.art]||tones.question;
 const size=Math.min(...lines.map(line=>fit(line,139)));
 return `<div class="sheet credits" style="position:absolute;inset:0;background:${ink};display:flex;flex-direction:column;padding:80px 76px;color:#faf9f6;font:800 36px/1.25 'Apple SD Gothic Neo',sans-serif;letter-spacing:-.04em">
 <div style="margin:auto 0;font-weight:900;letter-spacing:-.06em;font-size:${size}px;line-height:1.18;-webkit-text-stroke:1px">
 <div style="background:${accent};width:94px;height:12px;margin-bottom:48px"></div>
 ${lines.map((line,i)=>`<div style="white-space:nowrap;color:${i===lines.length-1?accent:'#faf9f6'}">${e(line)}</div>`).join('')}
 </div>
 <div style="display:flex;align-items:baseline;gap:30px;border-top:2px solid #41424a;padding-top:26px;font-size:32px;font-weight:600;color:#d5d6db;word-break:keep-all">
 <span style="flex:none;color:#a2a4ad;font-size:28px">출처</span><span>${names.map(e).join(' · ')}</span>
 </div></div>`;
}
