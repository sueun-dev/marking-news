import {db} from './db.mjs';
import {words} from './text.mjs';

// No async work or networking inside a savepoint. Safe to nest in replay tests.
export function atomic(fn){
  db.exec('SAVEPOINT marking_batch');
  try{
    const result=fn();
    db.exec('RELEASE marking_batch');
    return result;
  }catch(e){
    db.exec('ROLLBACK TO marking_batch; RELEASE marking_batch');
    throw e;
  }
}

// Inverted index for exact stem matches. Only title changes invalidate tokens;
// story membership is read live, including merges and follow-ups.
export function syncTerms(){
  const present=db.prepare("SELECT 1 FROM sqlite_schema WHERE name='mark_terms_v1'").get();
  if(!present)db.exec(`
    CREATE TABLE mark_terms_v1(term TEXT NOT NULL, item INTEGER NOT NULL, PRIMARY KEY(term,item)) WITHOUT ROWID;
    CREATE INDEX mark_terms_by_item ON mark_terms_v1(item);
    CREATE TABLE mark_dirty(item INTEGER PRIMARY KEY);
    CREATE TRIGGER mark_insert AFTER INSERT ON items BEGIN
      INSERT OR IGNORE INTO mark_dirty VALUES(new.id);
    END;
    CREATE TRIGGER mark_change AFTER UPDATE OF title,id ON items BEGIN
      DELETE FROM mark_terms_v1 WHERE item=old.id;
      INSERT OR IGNORE INTO mark_dirty VALUES(new.id);
    END;
    CREATE TRIGGER mark_remove AFTER DELETE ON items BEGIN
      DELETE FROM mark_terms_v1 WHERE item=old.id;
      DELETE FROM mark_dirty WHERE item=old.id;
    END;
    INSERT INTO mark_dirty SELECT id FROM items;
  `);
  const pending=db.prepare('SELECT item,title FROM mark_dirty JOIN items ON items.id=mark_dirty.item').all();
  if(!pending.length)return;
  const insert=db.prepare('INSERT INTO mark_terms_v1(term,item) VALUES(?,?)');
  const clean=db.prepare('DELETE FROM mark_terms_v1 WHERE item=?');
  for(const {item,title} of pending){
    if(present)clean.run(item);
    for(const w of words(title))insert.run(w,item);
  }
  db.exec('DELETE FROM mark_dirty');
}
