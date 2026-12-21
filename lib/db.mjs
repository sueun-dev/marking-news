// 작업 상태 저장소 (SQLite). 모든 단계 결과를 여기 적어서, 중간에 끊겨도 다음 실행이 이어서 한다.
import { DatabaseSync } from 'node:sqlite';
import { DIRS } from './env.mjs';

export const db = new DatabaseSync(DIRS.db);
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY,
  source TEXT NOT NULL,
  guid TEXT NOT NULL,
  url TEXT,
  title TEXT NOT NULL,
  summary TEXT,
  published_at TEXT,
  fetched_at TEXT NOT NULL,
  breaking INTEGER DEFAULT 0,
  correction INTEGER DEFAULT 0,
  story_id INTEGER,
  UNIQUE(source, guid)
);
CREATE INDEX IF NOT EXISTS correction_recent ON items(fetched_at) WHERE correction=1;
CREATE INDEX IF NOT EXISTS items_story ON items(story_id);
CREATE INDEX IF NOT EXISTS items_fetched ON items(fetched_at);
CREATE TABLE IF NOT EXISTS stories (
  id INTEGER PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'open',
  parent_id INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  first_seen TEXT NOT NULL,
  title TEXT,
  groups_at_triage INTEGER DEFAULT 0,
  triage_count INTEGER DEFAULT 0,
  triage TEXT,
  gate TEXT,
  draft TEXT,
  qa TEXT,
  render_dir TEXT,
  media_urls TEXT,
  container_id TEXT,
  media_id TEXT,
  permalink TEXT,
  published_at TEXT,
  attempts INTEGER DEFAULT 0,
  next_attempt_at TEXT,
  hold_reason TEXT,
  last_error TEXT
);
CREATE INDEX IF NOT EXISTS stories_status ON stories(status);
CREATE TABLE IF NOT EXISTS source_health (
  source TEXT PRIMARY KEY,
  last_ok TEXT,
  last_try TEXT,
  fails INTEGER DEFAULT 0,
  last_error TEXT,
  active_url INTEGER DEFAULT 0,
  alerted INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS corrections (
  id INTEGER PRIMARY KEY,
  story_id INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL,
  wrong TEXT,
  right TEXT,
  evidence TEXT,
  media_id TEXT
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL,
  story_id INTEGER,
  stage TEXT,
  msg TEXT
);
`);

export const now = () => new Date().toISOString();
export const J = v => (v == null ? null : JSON.stringify(v));
export const P = s => (s ? JSON.parse(s) : null);

export function event(storyId, stage, msg) {
  db.prepare('INSERT INTO events(at, story_id, stage, msg) VALUES (?,?,?,?)').run(now(), storyId ?? null, stage, String(msg).slice(0, 2000));
}
export function updateStory(id, patch) {
  const keys = Object.keys(patch);
  const sql = `UPDATE stories SET ${keys.map(k => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`;
  db.prepare(sql).run(...keys.map(k => patch[k] ?? null), now(), id);
}
export const getStory = id => db.prepare('SELECT * FROM stories WHERE id = ?').get(id);
export const storyItems = id => db.prepare('SELECT * FROM items WHERE story_id = ? ORDER BY published_at').all(id);
