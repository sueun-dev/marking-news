import {featureSlides,sourceSlide} from './feature.mjs';
// 카드 렌더링: 솔리드 배경 + 상단 분야 색 바. 사진은 쓰지 않는 게 기본(저작권), 꼭 필요하면 상단 40%에만.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { POLICY, CHROME, SOURCE } from './env.mjs';
import { kstDate, kstTime } from './editorial.mjs';

const run = promisify(execFile);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const br = s => esc(s).replace(/\n/g, '<br>');

const THEMES = {
  dark: { bg: '#0E0F12', ink: '#F5F5F6', sub: '#A3A6AF', line: '#2A2C33', card: '#17191E' },
  light: { bg: '#FFFFFF', ink: '#111214', sub: '#5F636B', line: '#E4E5E8', card: '#F4F5F7' },
};

function css(W, H, color, th) {
  return `
@import url('https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.min.css');
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:${W}px;height:${H}px;background:${th.bg};color:${th.ink};font-family:Pretendard,"Apple SD Gothic Neo",sans-serif;-webkit-font-smoothing:antialiased;word-break:keep-all;overflow-wrap:break-word}
.card{position:relative;width:${W}px;height:${H}px;display:flex;flex-direction:column;padding:0 84px 64px;overflow:hidden}
.bar{position:absolute;left:0;top:0;right:0;height:18px;background:${color}}
.head{margin-top:64px;display:flex;justify-content:space-between;align-items:center;font-size:26px;font-weight:600;color:${th.sub}}
.logo{display:flex;align-items:center;gap:12px;color:${th.ink};font-weight:800;font-size:30px;letter-spacing:-.02em}
.logo i{width:40px;height:40px;border-radius:10px;background:#E8364F;color:#fff;font-style:normal;font-weight:900;font-size:26px;display:flex;align-items:center;justify-content:center}
.cat{color:${color};font-weight:800}
.chips{margin-top:auto;display:flex;gap:14px;flex-wrap:wrap}
.chip{font-size:30px;font-weight:800;padding:10px 24px;border-radius:999px;border:3px solid ${color};color:${color}}
.chip.red{background:#E8364F;border-color:#E8364F;color:#fff}
.chip.dev{border-color:#F5B700;color:#F5B700}
h1 .impact{color:${color}}
h1{margin-top:34px;font-size:92px;line-height:1.18;font-weight:900;letter-spacing:-.04em}
.dek{margin-top:34px;font-size:40px;line-height:1.5;font-weight:500;color:${th.sub}}
.time{margin-top:40px;font-size:28px;color:${th.sub};font-weight:600}
.img{position:absolute;left:0;top:18px;right:0;height:40%;background-size:cover;background-position:center}
.img::after{content:"";position:absolute;inset:0;background:linear-gradient(to bottom,rgba(0,0,0,.2),${th.bg})}
.foot{margin-top:auto;padding-top:28px;border-top:2px solid ${th.line};display:flex;justify-content:space-between;font-size:26px;font-weight:600;color:${th.sub}}
.foot b{color:${color}}
.no{margin-top:86px;font-size:30px;font-weight:800;color:${color};letter-spacing:.04em}
h2{margin-top:18px;font-size:66px;line-height:1.22;font-weight:900;letter-spacing:-.035em}
ul{margin-top:52px;list-style:none;display:flex;flex-direction:column;gap:34px}
li{position:relative;padding-left:40px;font-size:41px;line-height:1.5;font-weight:500}
li::before{content:"";position:absolute;left:0;top:.62em;width:16px;height:16px;border-radius:4px;background:${color}}
.src{margin-top:46px;display:flex;flex-direction:column;gap:18px}
.src div{display:flex;justify-content:space-between;align-items:center;background:${th.card};border-radius:18px;padding:24px 30px;font-size:36px;font-weight:700}
.src span{font-size:28px;color:${th.sub};font-weight:600}
.verify{margin-top:36px;font-size:32px;font-weight:700;color:${color}}
.note{margin-top:22px;font-size:29px;line-height:1.6;color:${th.sub};font-weight:500}
`;
}

const head = (cat) => `<div class="head"><div class="logo"><i>m</i>${esc(POLICY.brand.name)}</div><div class="cat">${esc(cat)}</div></div>`;
const foot = (n, total, last) => `<div class="foot"><span>${esc(POLICY.brand.handle)}</span><span>${n}/${total} ${last ? '' : '<b>넘겨서 보기 →</b>'}</span></div>`;

const models = new WeakMap();
export function buildSlides({draft,gate,items,createdAt=new Date()}){
  const model={draft,gate,items,createdAt};
  const slides=htmlSlides(model);
  models.set(slides,model);
  return slides;
}

function htmlSlides({draft,gate,items,createdAt}) {
  if (draft.cover.art) return featureSlides({draft,gate,items,createdAt});
  const total = draft.body.length + 2;
  const slides = [];
  const chips = [];
  if (draft.breaking) chips.push('<span class="chip red">속보</span>');
  else chips.push(`<span class="chip">${esc(draft.cover.kicker)}</span>`);
  if (draft.developing) chips.push('<span class="chip dev">확인 중</span>');
  slides.push(`${head(draft.category)}
<div class="chips" style="margin-top:auto">${chips.join('')}</div>
<h1>${draft.cover.headline.split('\n').map((line,i) => {
  const units = [...line].reduce((n,c)=>n+(/[ -~]/.test(c)?0.56:1),0);
  return `<span class="${i?'impact':''}" style="display:block;font-size:${Math.max(60,Math.min(124,Math.floor(904/units)))}px">${esc(line)}</span>`;
}).join('')}</h1>
<p class="dek">${esc(draft.cover.dek)}</p>
<p class="time">${esc(kstDate(createdAt))} ${esc(kstTime(createdAt))} 기준</p>
<div style="height:70px"></div>
${foot(1, total)}`);
  draft.body.forEach((b, i) => slides.push(`${head(draft.category)}
<div class="no">${String(i + 1).padStart(2, '0')}</div>
<h2>${br(b.title)}</h2>
<ul>${b.points.map(p => `<li>${esc(p)}</li>`).join('')}</ul>
${foot(i + 2, total)}`));
  slides.push(sourceSlide(draft,items,gate));
  return slides;
}

function valid(bytes,w,h){
  return bytes.length>=10000 && bytes.readUInt32BE(0)===0x89504e47 &&
    bytes.readUInt32BE(16)===w && bytes.readUInt32BE(20)===h;
}
async function shoot(html,png,w,h){
  const temp=fs.mkdtempSync(path.join(path.dirname(png),'.chrome-'));
  const src=path.join(temp,'card.html'), out=path.join(temp,'card.png');
  try{
    fs.writeFileSync(src,html);
    await run(CHROME,['--headless=new','--disable-gpu','--hide-scrollbars',
      '--force-device-scale-factor=1','--no-first-run','--no-default-browser-check',
      '--user-data-dir='+path.join(temp,'profile'),'--window-size='+w+','+h,
      '--virtual-time-budget=8000','--screenshot='+out,pathToFileURL(src).href],{timeout:45000});
    if(!valid(fs.readFileSync(out),w,h))throw Error('Invalid Chrome PNG');
    fs.renameSync(out,png);
  }finally{fs.rmSync(temp,{recursive:true,force:true,maxRetries:3})}
}

async function renderSet(files,model,chrome){
  const mode=process.env.NEWSROOM_RENDERER||'auto';
  if(!['auto','canvas','chrome'].includes(mode))throw Error('Invalid NEWSROOM_RENDERER');
  if(mode!=='canvas' && (mode==='chrome'||fs.existsSync(CHROME))){
    try{
      // Probe one slide before launching parallel workers. No mixed decks.
      await chrome(0);
      const jobs=files.keys(); jobs.next();
      async function worker(){for(const i of jobs)await chrome(i)}
      const workers=await Promise.allSettled([worker(),worker()]);
      const failure=workers.find(r=>r.status==='rejected');
      if(failure)throw failure.reason;
      return;
    }catch(error){
      if(mode==='chrome'||!model)throw error;
      console.warn('Chrome unavailable ('+(error.signal||error.code||error.name)+'); rendering full deck with Canvas.');
    }
  }
  if(!model)throw Error('Canvas requires slides created with buildSlides');
  const {raster}=await import('./canvas.mjs');
  for(const [i,file] of files.entries()){
    const bytes=await raster(model,i);
    if(!valid(bytes,1080,model.correction?1920:1350))throw Error('Invalid Canvas PNG');
    fs.writeFileSync(file,bytes);
  }
}

export async function renderCards(slides, { category, outDir, theme = POLICY.theme }) {
  const W = 1080, H = 1350, th = THEMES[theme] || THEMES.dark;
  const color = POLICY.categories[category]?.color || '#E8364F';
  fs.mkdirSync(outDir, { recursive: true });
  const files=slides.map((_,i)=>path.join(outDir,'card-'+String(i+1).padStart(2,'0')+'.png'));
  const style=css(W,H,color,th);
  await renderSet(files,models.get(slides),async i=>{
    const body=slides[i];
    await shoot(`<!doctype html><meta charset="utf-8"><style>${body.includes('class="sheet') ? style.slice(style.indexOf("*{")) : style}</style><div class="card"><div class="bar"></div>${body}</div>`, files[i], W, H);
  });
  return files;
}

// 정정 스토리 (1080x1920)
export async function renderCorrection({ wrong, right, postDate, outDir }) {
  const W = 1080, H = 1920, th = THEMES.dark;
  fs.mkdirSync(outDir, { recursive: true });
  const png = path.join(outDir, 'correction.png');
  const body = `<div class="bar" style="background:#F5B700"></div>
<div class="head"><div class="logo"><i>m</i>${esc(POLICY.brand.name)}</div><div class="cat" style="color:#F5B700">정정</div></div>
<h1 style="margin-top:220px">바로잡습니다</h1>
<p class="dek">${esc(postDate)} 게시물에 잘못된 내용이 있었습니다.</p>
<div class="src" style="margin-top:80px">
 <div style="display:block"><span>잘못된 내용</span><p style="margin-top:14px;font-size:40px;line-height:1.5;text-decoration:line-through;color:${th.sub}">${esc(wrong)}</p></div>
 <div style="display:block"><span>바른 내용</span><p style="margin-top:14px;font-size:44px;line-height:1.5">${esc(right)}</p></div>
</div>
<p class="note" style="margin-top:60px">혼란을 드려 죄송합니다. 앞으로 더 꼼꼼히 확인하겠습니다.</p>
<div class="foot"><span>${esc(POLICY.brand.handle)}</span><span>${esc(kstDate())}</span></div>`;
  await renderSet([png],{correction:{wrong,right,postDate},createdAt:new Date()},()=>shoot(`<!doctype html><meta charset="utf-8"><style>${css(W, H, '#F5B700', th)}</style><div class="card">${body}</div>`, png, W, H));
  return png;
}
