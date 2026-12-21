export const sleep = ms => new Promise(r => setTimeout(r, ms));
// 같은 일을 몇 번 다시 시도. 매번 실패하면 마지막 에러를 던진다.
export async function retry(fn, { tries = 3, base = 1500, label = '' } = {}) {
  let err;
  for (let i = 0; i < tries; i++) {
    try { return await fn(i); } catch (e) {
      err = e;
      if (e?.permanent) break;
      if (i < tries - 1) await sleep(base * 2 ** i);
    }
  }
  if (label && err) err.message = `${label}: ${err.message}`;
  throw err;
}
export async function fetchWithTimeout(url, opt = {}, ms = 15000) {
  // Keep the deadline active until the response body has been consumed.
  const timeout = AbortSignal.timeout(ms);
  const signal = opt.signal ? AbortSignal.any([opt.signal, timeout]) : timeout;
  return fetch(url, { ...opt, signal });
}
