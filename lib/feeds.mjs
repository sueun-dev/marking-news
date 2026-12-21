import {atomic} from './cache.mjs';
import { native, metrics } from './accelerate.mjs';
// 수집: RSS/Atom을 읽어 items 테이블에 넣는다. 주소가 죽으면 다음 백업 주소로 넘어간다.
import { db, now } from './db.mjs';
import { SOURCES, POLICY } from './env.mjs';
import { retry, fetchWithTimeout } from './retry.mjs';
import { log, notify } from './log.mjs';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”' };
function entity(n) {
  return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)
    ? String.fromCodePoint(n) : '�';
}
export function decode(s) {
  if(typeof s==='string' && !/[<&]/.test(s))return s.replace(/\s+/g,' ').trim();
  return String(s ?? '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    // A feed can cut an encoded unit in the middle. Never invent the missing unit.
    .replace(/&#(?:x[0-9a-f]+|[0-9]+)(?=···$)/i, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => entity(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => entity(+d))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ')
    .trim();
}
function cleanLink(link) {
  if (!/[?&]utm_/i.test(link)) return link;
  const [head, ...anchor] = link.split('#');
  const pos = head.indexOf('?');
  if (pos < 0) return link;
  const query = head.slice(pos+1).split('&').filter(k => !/^utm_/i.test(k)).join('&');
  return [head.slice(0,pos)+(query?'?'+query:''),...anchor].join('#');
}
const tag = (block, name) => {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? m[1] : '';
};

export function parseFeed(xml) {
  if(native && typeof xml==='string'){
    try {
      const ranges=native.feed(xml), out=[];
      for(let p=0;p<ranges.length;p+=24){
        const read=n=>xml.slice(ranges[p+n*2],ranges[p+n*2+1]);
        const title=decode(read(1));if(!title)continue;
        const link=decode(read(2)) || (read(0).match(/<link[^>]*href="([^"]+)"/i)||[])[1] || '';
        const guid=decode(read(3))||decode(read(4))||link||title;
        const summary=decode(read(5)||read(6)||read(7));
        const date=decode(read(8)||read(9)||read(10)||read(11));
        const stamp=date?Date.parse(date):NaN;
        out.push({title,url:cleanLink(link),guid,summary,published_at:Number.isFinite(stamp)?new Date(stamp).toISOString():null});
      }
      metrics.feeds++;
      return out;
    } catch(err){console.warn('feed parser fallback',err.message);}
  }
  return parseFeedJS(xml);
}
function parseFeedJS(xml) {
  const out = [];
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  for (const b of blocks) {
    const title = decode(tag(b, 'title'));
    let link = decode(tag(b, 'link'));
    if (!link) link = (b.match(/<link[^>]*href="([^"]+)"/i) || [])[1] || '';
    const guid = decode(tag(b, 'guid')) || decode(tag(b, 'id')) || link || title;
    const summary = decode(tag(b, 'description') || tag(b, 'summary') || tag(b, 'content:encoded'));
    const dateRaw = decode(tag(b, 'pubDate') || tag(b, 'dc:date') || tag(b, 'published') || tag(b, 'updated'));
    const d = dateRaw ? new Date(dateRaw) : null;
    if (!title) continue;
    out.push({ title, url: cleanLink(link), guid, summary, published_at: d && !isNaN(d) ? d.toISOString() : null });
  }
  return out;
}

const BREAKING = new RegExp(POLICY.detect.breaking_title_pattern);
const CORRECTION = /바로잡습니다|정정보도|\[정정\]|반론보도|\[바로잡기\]/;

const health = id => db.prepare('SELECT * FROM source_health WHERE source = ?').get(id)
  || (db.prepare('INSERT INTO source_health(source) VALUES (?)').run(id), db.prepare('SELECT * FROM source_health WHERE source = ?').get(id));

async function fetchSource(src, h) {
  // 지금 쓰는 주소부터, 실패하면 다음(백업) 주소로
  const order = src.urls.map((_, i) => (h.active_url + i) % src.urls.length);
  let lastErr;
  for (const idx of order) {
    try {
      const xml = await retry(async () => {
        const r = await fetchWithTimeout(src.urls[idx], { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh) marking-news-rss/1.0' } });
        if (!r.ok) { await r.body?.cancel(); throw new Error(`HTTP ${r.status}`); }
        return r.text();
      }, { tries: 2, base: 1000 });
      const items = parseFeed(xml);
      if (!items.length) throw new Error('항목 0개');
      if (idx !== h.active_url) log('collect', `${src.id}: 백업 주소로 전환 (${idx})`);
      return { items, idx };
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

export async function collect({ force = false } = {}) {
  const ins = db.prepare(`INSERT OR IGNORE INTO items(source, guid, url, title, summary, published_at, fetched_at, breaking, correction)
                          VALUES (?,?,?,?,?,?,?,?,?)`);
  let added = 0;
  const due = SOURCES.filter(s => {
    const h = health(s.id);
    return force || !h.last_try || Date.now() - Date.parse(h.last_try) >= (s.interval || 300) * 1000 - 5000;
  });
  await Promise.all(due.map(async src => {
    const h = health(src.id);
    db.prepare('UPDATE source_health SET last_try = ? WHERE source = ?').run(now(), src.id);
    try {
      const { items, idx } = await fetchSource(src, h);
      const n=atomic(()=>{
        let count=0;
      for (const it of items) {
        const r = ins.run(src.id, it.guid, it.url, it.title, it.summary.slice(0, 4000), it.published_at, now(),
          BREAKING.test(it.title) ? 1 : 0, CORRECTION.test(it.title) ? 1 : 0);
        count += Number(r.changes);
      }
        return count;
      });
      added += n;
      if (h.fails >= 3 && h.alerted) notify('marking.news 소스 복구', `${src.name} 수집 다시 정상`);
      db.prepare('UPDATE source_health SET last_ok = ?, fails = 0, last_error = NULL, active_url = ?, alerted = 0 WHERE source = ?').run(now(), idx, src.id);
    } catch (e) {
      const fails = h.fails + 1;
      db.prepare('UPDATE source_health SET fails = ?, last_error = ? WHERE source = ?').run(fails, String(e.message).slice(0, 300), src.id);
      log('collect', `${src.id} 실패 (${fails}회 연속): ${e.message}`);
      if (fails >= 5 && !h.alerted) {
        notify('marking.news 소스 장애', `${src.name} ${fails}회 연속 실패. 다른 소스로 계속 수집 중`);
        db.prepare('UPDATE source_health SET alerted = 1 WHERE source = ?').run(src.id);
      }
    }
  }));
  if (added) log('collect', `새 기사 ${added}건 (소스 ${due.length}곳 확인)`);
  return added;
}
