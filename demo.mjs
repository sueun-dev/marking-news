import fs from 'node:fs';
import path from 'node:path';
import {DIRS,SOURCE} from './lib/env.mjs';
import {buildSlides,renderCards} from './lib/render.mjs';
SOURCE.demo={name:'설치 확인용 가상 자료'};
const draft={
  category:'IT·과학',breaking:false,developing:false,
  cover:{art:'question',kicker:'설치 테스트 · 가상 예시',headline:'기사 한 건이\n카드가 되기까지',dek:'지금 내 맥에서 만든 미리보기입니다.'},
  body:[{title:'이렇게 확인하세요',points:['첫 장의 제목과 계정명을 확인하세요.','한글이 잘리지 않는지 읽어 보세요.','마지막 장에는 출처가 표시됩니다.']}],
  closing:'세 장이 보이면\n렌더링 성공',used_item_ids:[1]
};
const outDir=fs.mkdtempSync(path.join(DIRS.out,'demo-'));
const slides=buildSlides({draft,items:[{id:1,source:'demo'}],gate:{confirmedItemIds:[1]}});
const files=await renderCards(slides,{category:draft.category,outDir});
if(files.length!==3)throw Error('Expected 3 cards');
for(const f of files){
  const b=fs.readFileSync(f);
  if(b.readUInt32BE(16)!==1080||b.readUInt32BE(20)!==1350)throw Error('Wrong card dimensions');
  console.log(f);
}
