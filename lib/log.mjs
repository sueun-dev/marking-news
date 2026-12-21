import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { DIRS } from './env.mjs';

const file = path.join(DIRS.logs, 'newsroom.log');
export function log(stage, msg, extra) {
  const line = `${new Date().toISOString()} [${stage}] ${msg}${extra ? ' ' + JSON.stringify(extra) : ''}`;
  fs.appendFileSync(file, line + '\n');
  if (process.stdout.isTTY || process.env.NEWSROOM_VERBOSE) console.log(line);
}
// 맥 알림 (보류·실패·정정 후보 등 사람이 봐야 할 일)
export function notify(title, body) {
  log('notify', `${title}: ${body}`);
  const esc = s => String(s).replace(/["\\]/g, '\\$&').slice(0, 200);
  execFile('osascript', ['-e', `display notification "${esc(body)}" with title "${esc(title)}"`], () => {});
}
