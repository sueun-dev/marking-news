import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {loadImage,createCanvas} from '@napi-rs/canvas';

const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'card test '));
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
process.env.NEWSROOM_HOME=tmp;
process.env.CHROME='/usr/bin/false';
process.env.NEWSROOM_RENDERER='auto';
const {renderCards,buildSlides,renderCorrection}=await import('../lib/render.mjs');
const draft={category:'경제',cover:{headline:'카드 테스트\n두 번째 줄',kicker:'가상 예시',dek:'한글 표시 확인',art:'question'},
  body:[{title:'두 번째 장',points:['첫 번째 문장','두 번째 문장']}],closing:'마지막 장',used_item_ids:[7]};
const slides=()=>buildSlides({draft,gate:{confirmedItemIds:[7]},items:[{source:'sbs',id:7}]});
async function check(f,h){
  const img=await loadImage(fs.readFileSync(f));
  assert.deepEqual([img.width,img.height],[1080,h]);
  const c=createCanvas(108,135).getContext('2d');c.drawImage(img,0,0,108,135);
  const pixels=c.getImageData(0,0,108,135).data;
  assert(new Set(pixels).size>40,'blank output');
}
test('failed browser falls back to complete PNG deck, including credit slide',async()=>{
  const files=await renderCards(slides(),{category:'경제',outDir:tmp});
  assert.equal(files.length,3);
  for(const f of files)await check(f,1350);
  assert(!fs.readdirSync(tmp).some(f=>f.startsWith('.chrome-')));
});
test('correction renders without a browser',async()=>{
  const f=await renderCorrection({wrong:'이전 내용',right:'정정 내용',postDate:'1월 1일',outDir:tmp});
  await check(f,1920);
});
test('all illustration types work in local mode',async()=>{
  process.env.NEWSROOM_RENDERER='canvas';
  for(const art of ['gift','taxi','turn','quote','money']){
    draft.cover.art=art;
    const [f]=await renderCards(slides(),{category:'경제',outDir:tmp});
    await check(f,1350);
  }
});
