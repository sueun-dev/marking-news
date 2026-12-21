// Local rasterizer. Consume the same structured draft as the HTML renderer.
import {createCanvas, GlobalFonts, loadImage} from '@napi-rs/canvas';
import {POLICY,SOURCE} from './env.mjs';
import {art,tones} from './feature.mjs';
import {kstISODate} from './editorial.mjs';

const family=['Apple SD Gothic Neo','Noto Sans CJK KR','Noto Sans KR','Malgun Gothic']
  .find(f=>GlobalFonts.has(f));
const ink='#101116', paper='#fcfaf2';
export function checkFont(){
  if(!family) throw Error('Install a Korean system font (Apple SD Gothic Neo or Noto Sans KR).');
  return family;
}

export async function raster(model,index){
  checkFont();
  const {draft,items,gate,createdAt,correction}=model;
  const height=correction?1920:1350;
  const canvas=createCanvas(1080,height), ctx=canvas.getContext('2d');
  const accent=correction?'#F5B700':tones[draft.cover.art]||tones.question;
  const count=correction?1:draft.body.length+2;
  const cover=!correction && index===0, last=!correction && index===count-1;
  const fg=cover?ink:paper;
  const box=(x,y,w,h,c)=>{ctx.fillStyle=c;ctx.fillRect(x,y,w,h)};
  box(0,0,1080,height,cover?accent:ink);
  ctx.textBaseline='top';
  function text(value,x,y,width,limit,size,color=fg,weight=800,align='left'){
    const lines=[];
    for(;size>=24;size-=2){
      lines.length=0;
      ctx.font=weight+' '+size+'px "'+family+'"';
      for(const part of String(value).split('\n')){
        let line='';
        for(const word of part.split(/\s+/)){
          if(line && ctx.measureText(line+' '+word).width>width){lines.push(line);line=''}
          if(line)line+=' ';
          for(const char of word){
            if(line && ctx.measureText(line+char).width>width){lines.push(line);line=''}
            line+=char;
          }
        }
        lines.push(line);
      }
      if(lines.length*size*1.22<=limit)break;
    }
    if(size<24)throw Error('Text does not fit. Shorten the draft.');
    ctx.textAlign=align;
    ctx.fillStyle=color;
    for(const line of lines){ctx.fillText(line,x,y);y+=size*1.22}
    return y;
  }
  if(last){
    box(76,410,100,14,accent);
    text(draft.closing||draft.body.at(-1)?.title||draft.cover.headline,76,486,928,530,128);
    const ids=new Set(draft.used_item_ids?.length?draft.used_item_ids:gate.confirmedItemIds);
    const names=[...new Set(items.filter(i=>ids.has(i.id)).map(i=>SOURCE[i.source]?.name).filter(Boolean))];
    if(!names.length)throw Error('Missing source');
    box(76,1140,928,2,'#484954');
    text('출처',76,1190,90,60,32,'#aaabb5');
    text(names.join(' · '),186,1185,815,128,37);
  }else{
    text(POLICY.brand.handle,76,60,450,64,38);
    text((correction?'정정':draft.category)+'   /   '+kstISODate(createdAt).replaceAll('-','.'),
      1004,63,470,64,33,fg,700,'right');
    box(76,128,928,3,fg);
    if(cover){
      const c=draft.cover;
      if(['question','money',undefined].includes(c.art)){
        ctx.save();ctx.translate(540,360);ctx.rotate(-0.14);ctx.translate(-540,-360);
        text(c.art==='money'?'₩':'?!',540,164,800,480,362,ink,900,'center');
        ctx.restore();
      }else{
        const svg=art(c.art).replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" width="920" height="435" ');
        ctx.drawImage(await loadImage(Buffer.from(svg)),80,160,920,435);
      }
      text((draft.breaking?'속보 · ':'')+c.kicker+(draft.developing?' · 확인 중':''),76,612,928,76,40);
      text(c.headline,76,717,928,335,135,ink,900);
      text(c.dek,76,1060,928,147,45);
    }else{
      const body=correction?{title:'바로잡습니다',points:[
        correction.postDate+' 게시물 정정', '잘못된 내용 · '+correction.wrong,
        '바른 내용 · '+correction.right, '혼란을 드려 죄송합니다.']}:draft.body[index-1];
      box(76,230,96,12,accent);
      text(body.title,76,292,928,256,96,accent,900);
      const step=(height-660)/body.points.length;
      body.points.forEach((point,i)=>{
        const y=569+i*step;
        box(76,y,928,2,'#484954');
        text(point,76,y+29,928,step-46,49,fg,650);
      });
    }
    box(76,height-125,928,2,fg);
    text(String(index+1).padStart(2,'0')+' / '+String(count).padStart(2,'0'),76,height-93,280,64,34);
    if(!correction)text('→',1004,height-100,180,80,44,fg,800,'right');
  }
  return canvas.toBuffer('image/png');
}
