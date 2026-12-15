'use strict';
// قاعدة البيانات: SQLite المدمج في Node (node:sqlite) - من غير مكتبات native
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../config/settings');
const log = require('./logger');

// نخفي تحذير "experimental" بتاع SQLite بس (باقي التحذيرات زي ما هي)
const origEmit = process.emitWarning;
process.emitWarning = function (w, ...a) {
  if (/SQLite/i.test(String((w && w.message) || w))) return;
  return origEmit.call(this, w, ...a);
};
let DatabaseSync;
try { ({ DatabaseSync } = require('node:sqlite')); } finally { process.emitWarning = origEmit; }

const file = process.env.LENDO_DB || path.join(DATA_DIR, 'lendo.db');
fs.mkdirSync(path.dirname(file), { recursive: true });
const db = new DatabaseSync(file);
db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;');

// كل عنصر = ترقية للمخطط. متتعدلش القديمة، بنضيف جديدة بس.
const MIGRATIONS = [
  `
  CREATE TABLE messages (
    id INTEGER PRIMARY KEY,
    wa_id TEXT NOT NULL,
    group_jid TEXT NOT NULL,
    sender_jid TEXT,
    sender_name TEXT,
    ts INTEGER NOT NULL,
    type TEXT NOT NULL DEFAULT 'text',
    text TEXT,
    media_meta TEXT,
    is_admin INTEGER NOT NULL DEFAULT 0,
    mentions_all INTEGER NOT NULL DEFAULT 0,
    summarized INTEGER NOT NULL DEFAULT 0,
    UNIQUE (group_jid, wa_id)
  );
  CREATE INDEX idx_messages_pending ON messages (summarized, group_jid, ts);

  CREATE TABLE reactions (
    group_jid TEXT NOT NULL,
    wa_id TEXT NOT NULL,
    reactor TEXT NOT NULL,
    emoji TEXT,
    ts INTEGER NOT NULL,
    PRIMARY KEY (group_jid, wa_id, reactor)
  );

  CREATE TABLE alerts_sent (
    group_jid TEXT NOT NULL,
    wa_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    ts INTEGER NOT NULL,
    PRIMARY KEY (group_jid, wa_id, kind)
  );

  CREATE TABLE summaries (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL,
    ts INTEGER NOT NULL,
    from_ts INTEGER,
    to_ts INTEGER,
    msg_count INTEGER NOT NULL DEFAULT 0,
    text TEXT
  );

  CREATE TABLE watched_groups (
    jid TEXT PRIMARY KEY,
    name TEXT,
    added_ts INTEGER NOT NULL
  );

  CREATE TABLE reminders (
    id INTEGER PRIMARY KEY,
    text TEXT NOT NULL,
    due_ts INTEGER NOT NULL,
    created_ts INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
  );
  CREATE INDEX idx_reminders_due ON reminders (status, due_ts);

  CREATE TABLE calendar_events (
    id INTEGER PRIMARY KEY,
    gcal_id TEXT,
    source_group TEXT,
    source_msg TEXT,
    title TEXT NOT NULL,
    start_ts INTEGER NOT NULL,
    end_ts INTEGER,
    updated_ts INTEGER NOT NULL
  );

  CREATE TABLE api_usage (
    day TEXT NOT NULL,
    scope TEXT NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    requests INTEGER NOT NULL DEFAULT 0,
    tokens INTEGER NOT NULL DEFAULT 0,
    errors INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day, scope, provider, model)
  );
  `,
  `
  ALTER TABLE messages ADD COLUMN edited INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE messages ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE messages ADD COLUMN from_me INTEGER NOT NULL DEFAULT 0;
  `,
  `
  ALTER TABLE messages ADD COLUMN transcript TEXT;
  ALTER TABLE messages ADD COLUMN mentions_me INTEGER NOT NULL DEFAULT 0;
  `,
  `
  ALTER TABLE reminders ADD COLUMN kind TEXT NOT NULL DEFAULT 'user';
  ALTER TABLE reminders ADD COLUMN event_id INTEGER;
  ALTER TABLE reminders ADD COLUMN sent_ts INTEGER;
  ALTER TABLE calendar_events ADD COLUMN type TEXT NOT NULL DEFAULT 'other';
  ALTER TABLE calendar_events ADD COLUMN status TEXT NOT NULL DEFAULT 'active';
  ALTER TABLE calendar_events ADD COLUMN course TEXT;
  ALTER TABLE calendar_events ADD COLUMN all_day INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE calendar_events ADD COLUMN confidence REAL;
  ALTER TABLE calendar_events ADD COLUMN source_text TEXT;
  ALTER TABLE calendar_events ADD COLUMN pending_action TEXT;
  ALTER TABLE calendar_events ADD COLUMN sync_error TEXT;
  ALTER TABLE calendar_events ADD COLUMN created_ts INTEGER;
  CREATE INDEX idx_events_status ON calendar_events (status, start_ts);
  CREATE TABLE assistant_log (
    id INTEGER PRIMARY KEY,
    ts INTEGER NOT NULL,
    role TEXT NOT NULL,
    text TEXT NOT NULL
  );
  `,
  `
  ALTER TABLE calendar_events ADD COLUMN origin TEXT NOT NULL DEFAULT 'bot';
  ALTER TABLE calendar_events ADD COLUMN gcal_updated TEXT;
  CREATE INDEX idx_events_gcal ON calendar_events (gcal_id);
  `,
  `
  CREATE TABLE banned_items (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL,
    hash TEXT NOT NULL UNIQUE,
    preview TEXT,
    created_ts INTEGER NOT NULL
  );
  CREATE TABLE member_actions (
    id INTEGER PRIMARY KEY,
    group_jid TEXT NOT NULL,
    user_ids TEXT NOT NULL,
    mention_jid TEXT,
    action TEXT NOT NULL,
    arg TEXT,
    until_ts INTEGER,
    created_ts INTEGER NOT NULL,
    reason TEXT
  );
  CREATE INDEX idx_actions_group ON member_actions (group_jid, action);
  CREATE TABLE chat_groups (
    jid TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 0,
    updated_ts INTEGER NOT NULL
  );
  CREATE TABLE spam_strikes (
    day TEXT NOT NULL,
    user_key TEXT NOT NULL,
    n INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day, user_key)
  );
  `,
];

const clean = (params) => params.map((p) => (p === undefined ? null : p));

function version() { return db.prepare('PRAGMA user_version').get().user_version; }

function init() {
  const from = version();
  for (let v = from; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  log.info(`قاعدة البيانات جاهزة (مخطط v${version()})`);
  return version();
}

function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// حذف الرسايل الخام اللي اتلخصت وعدى عليها أيام (خصوصية + توفير مساحة)
function purgeSummarized(days = 14, hardDays = 30) {
  const now = Math.floor(Date.now() / 1000);
  const cutoff = now - days * 86400;
  const r = db.prepare('DELETE FROM messages WHERE (summarized = 1 AND ts < ?) OR ts < ?').run(cutoff, now - hardDays * 86400);
  db.prepare('DELETE FROM reactions WHERE ts < ?').run(cutoff);
  db.prepare('DELETE FROM alerts_sent WHERE ts < ?').run(cutoff);
  return Number(r.changes);
}

module.exports = {
  init, version, tx, purgeSummarized, file,
  run: (sql, ...p) => db.prepare(sql).run(...clean(p)),
  get: (sql, ...p) => db.prepare(sql).get(...clean(p)),
  all: (sql, ...p) => db.prepare(sql).all(...clean(p)),
  close: () => db.close(),
};
