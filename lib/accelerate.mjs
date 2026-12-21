import { createRequire } from 'node:module';
import { words, normTitle, similarity } from './text.mjs';
const require = createRequire(import.meta.url);
let engine;
if(process.env.MARKING_NATIVE!=='0') {
  try {
    const mod=require('./native/engine.node');
    const self=mod.scores(Uint32Array.of(1,2),Uint32Array.of(0,1,2),Uint32Array.of(0,0));
    if(self[0]===1 && mod.feed('<item><title>A</title></item>').length===24) engine=mod;
  } catch (err) { console.warn('marking.news JS fallback:',err.code||err.name); }
}
export const metrics={feeds:0,pairs:0};
export const native=engine;

// One dictionary per operation. Preserve JS Korean stemming and UTF-16 semantics.
export class TitleBatch {
  ids=new Map(); tokens=new Map(); data=new Uint32Array(4096); offsets=[0]; titles=[]; length=0;
  terms=new Map();
  words(title) {
    if (!this.terms.has(title)) this.terms.set(title,words(title));
    return this.terms.get(title);
  }
  addToken(key) {
    let token=this.tokens.get(key);
    if(token===undefined) { token=this.tokens.size;this.tokens.set(key,token); }
    if(this.length===this.data.length){
      const larger=new Uint32Array(this.length*2); larger.set(this.data);this.data=larger;
    }
    this.data[this.length++]=token;
  }
  encode(title){
    const found=this.ids.get(title);
    if(found!==undefined)return found;
    const id=this.ids.size;this.ids.set(title,id);this.titles.push(title);
    const text=normTitle(title).replaceAll(' ','');
    const grams=new Set();
    for(let i=1;i<text.length;i++)grams.add(text.charCodeAt(i-1)*65536+text.charCodeAt(i));
    for(const gram of grams)this.addToken(gram);
    this.offsets.push(this.length);
    for(const term of this.words(title))this.addToken(term);
    this.offsets.push(this.length);
    return id;
  }
  scores(pairs){
    if(!pairs.length)return [];
    if(engine) {
      try {
        const result=engine.scores(this.data.subarray(0,this.length),Uint32Array.from(this.offsets),pairs instanceof Uint32Array?pairs:Uint32Array.from(pairs));
        metrics.pairs+=result.length;
        return result;
      } catch(error){console.warn('native scoring fallback',error.message);}
    }
    return Float64Array.from({length:pairs.length/2},(_,i)=>similarity(this.titles[pairs[2*i]],this.titles[pairs[2*i+1]]));
  }
}
