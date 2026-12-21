// 이미지 공개 호스팅(GitHub 저장소) + Instagram API 게시. 단계마다 결과를 돌려줘서 호출 쪽이 DB에 저장한다.
import fs from 'node:fs';
import {setDefaultAutoSelectFamilyAttemptTimeout} from 'node:net';
setDefaultAutoSelectFamilyAttemptTimeout(2500);
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DIRS,settings,enabled } from './env.mjs';
import { retry, sleep, fetchWithTimeout } from './retry.mjs';

const API = () => `https://graph.instagram.com/${settings.version || 'v23.0'}`;
const sh = (cmd, a) => execFileSync(cmd, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

export async function uploadImages(files, slug) {
  assertLive();
  await me();
  const REPO = settings.repo;
  if (!/^[\w.-]+\/[\w.-]+$/.test(REPO)) throw Error('Invalid media repository');
  const info = JSON.parse(sh('gh',['repo','view',REPO,'--json','visibility,viewerPermission,defaultBranchRef']));
  if (info.visibility!=='PUBLIC' || info.defaultBranchRef?.name!=='main' || !['WRITE','ADMIN','MAINTAIN'].includes(info.viewerPermission)) throw Error('Check media repository');
  if (!REPO) throw Object.assign(new Error('MEDIA_REPO 없음'), { permanent: true });
  const repo = DIRS.media;
  if (!fs.existsSync(path.join(repo, '.git'))) sh('gh', ['repo', 'clone', REPO, repo, '--', '-q']);
  const remote=sh('git',['-C',repo,'remote','get-url','--push','origin']).replace(/\.git$/,'');
  if (!['https://github.com/'+REPO, 'git@github.com:'+REPO].includes(remote)) throw Error('Media remote mismatch');
  // GitHub 이메일 비공개 설정 때문에 noreply 주소로 커밋해야 push가 된다
  let email = ''; try { email = sh('git', ['-C', repo, 'config', 'user.email']); } catch {}
  if (!email.includes('noreply')) {
    sh('git', ['-C', repo, 'config', 'user.email', sh('gh', ['api', 'user', '--jq', '"\\(.id)+\\(.login)@users.noreply.github.com"'])]);
    sh('git', ['-C', repo, 'config', 'user.name', 'marking-news bot']);
  }
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
  const rel = `posts/${stamp}-${slug}`;
  fs.mkdirSync(path.join(repo, rel), { recursive: true });
  const urls = files.map((src, i) => {
    const name = `${String(i + 1).padStart(2, '0')}.jpg`;
    sh('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '92', src, '--out', path.join(repo, rel, name)]);
    return `https://raw.githubusercontent.com/${REPO}/main/${rel}/${name}`;
  });
  await retry(async () => {
    sh('git', ['-C', repo, 'pull', '--rebase', '-q']);
    sh('git', ['-C', repo, 'add', rel]);
    try { sh('git', ['-C', repo, 'commit', '-q', '-m', `media: ${rel}`]); } catch { /* 이미 커밋됨 */ }
    sh('git', ['-C', repo, 'push', '-q', 'origin', 'HEAD:main']);
  }, { tries: 3, label: 'GitHub 업로드' });
  await Promise.all(urls.map(async u => {
    await retry(async () => {
      const r = await fetchWithTimeout(u, { method: 'HEAD' });
      if (!r.ok || !(r.headers.get('content-type') || '').startsWith('image/')) throw new Error('공개 URL 아직 안 열림');
    }, { tries: 6, base: 1500, label: u });
  }));
  return urls;
}

function assertLive(){
  if(!enabled()) throw Error('Preview mode: external writes disabled');
}
async function ig(method, p, params = {}) {
  if (method!=='GET') assertLive();
  const token=JSON.parse(fs.readFileSync(DIRS.token,'utf8')).access_token;
  if (!token) throw Error('Missing local Instagram token');
  const body = new URLSearchParams(params);
  const headers={Authorization:'Bearer '+token};
  const request = async () => {
    try {
      return method === 'GET' ? await fetchWithTimeout(`${API()}${p}?${body}`,{headers,redirect:'error'}) : await fetchWithTimeout(API() + p, { method, body,headers,redirect:'error' }, 45000);
    } catch (err) {
      throw new Error('Instagram ' + method + ' 연결 실패 ' + (err.cause?.code || err.name));
    }
  };
  // 게시 자체는 캡션 확인을 거친 다음 회차에서만 재시도
  const res = method === 'GET' || p.endsWith('/media')
    ? await retry(request, { tries: 3, base: 1500 }) : await request();
  const j = await res.json();
  if (!res.ok || j.error) {
    const e = new Error(`${p}: ${j.error?.message || res.status} (code ${j.error?.code ?? '-'})`);
    if ([10, 100, 190, 200].includes(j.error?.code)) e.permanent = true; // 권한·토큰·파라미터 오류
    throw e;
  }
  return j;
}
async function waitReady(id) {
  for (let t = 0; t < 40; t++) {
    const { status_code } = await ig('GET', `/${id}`, { fields: 'status_code' });
    if (status_code === 'FINISHED') return;
    if (status_code === 'ERROR' || status_code === 'EXPIRED') throw new Error(`컨테이너 ${id}: ${status_code}`);
    await sleep(3000);
  }
  throw new Error(`컨테이너 ${id} 준비 시간 초과`);
}
export async function me() {
  const r = await ig('GET', '/me', { fields: 'user_id,username' });
  if (!settings.username || r.username !== settings.username) throw Object.assign(new Error('Instagram 계정 불일치'), {permanent:true});
  return { uid: r.user_id || r.id, username: r.username };
}

// 1단계: 컨테이너 만들기 (게시 전). 결과 id를 DB에 저장해 두면 재시작해도 다시 안 만든다.
export async function createCarousel(urls, caption) {
  const { uid } = await me();
  if (urls.length === 1) {
    const c = await ig('POST', `/${uid}/media`, { image_url: urls[0], caption });
    await waitReady(c.id); return c.id;
  }
  const kids = [];
  for (const u of urls) kids.push((await ig('POST', `/${uid}/media`, { image_url: u, is_carousel_item: 'true' })).id);
  await Promise.all(kids.map(waitReady));
  const car = await ig('POST', `/${uid}/media`, { media_type: 'CAROUSEL', children: kids.join(','), caption });
  await waitReady(car.id);
  return car.id;
}
export async function createStory(url) {
  const { uid } = await me();
  const c = await ig('POST', `/${uid}/media`, { media_type: 'STORIES', image_url: url });
  await waitReady(c.id);
  return c.id;
}
// 2단계: 게시. 중복 게시를 막기 위해 직전에 같은 캡션이 이미 올라갔는지 먼저 본다.
export async function publish(containerId, caption) {
  const { uid } = await me();
  const already = await findRecentByCaption(caption);
  if (already) return already;
  const pub = await ig('POST', `/${uid}/media_publish`, { creation_id: containerId });
  const { permalink } = await ig('GET', `/${pub.id}`, { fields: 'permalink' });
  return { id: pub.id, permalink };
}
export async function findRecentByCaption(caption) {
  if (!caption) return null;
  const { data } = await ig('GET', '/me/media', { fields: 'id,caption,permalink,timestamp', limit: '10' });
  if (!Array.isArray(data)) throw new Error('Instagram 최근 게시물 확인 실패');
  const hit = data.find(m => (m.caption || '').trim() === caption.trim());
  return hit ? { id: hit.id, permalink: hit.permalink } : null;
}
export async function publishingLimit() {
  const { uid } = await me();
  try {
    const r = await ig('GET', `/${uid}/content_publishing_limit`, { fields: 'quota_usage,config' });
    return r.data?.[0] || null;
  } catch { return null; }
}
