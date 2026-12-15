'use strict';
// ذاكرة الدردشة: آخر 200 رسالة لكل جروب في ملف (data/chat/*.json). بتتكتب كل 3 ثواني بكتابة آمنة.
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../config/settings');
const cfg = require('../config/chat');
const log = require('../core/logger');

const dir = path.join(DATA_DIR, 'chat');
const cache = new Map();
const dirty = new Set();
const fileOf = (jid) => path.join(dir, `${String(jid).replace(/[^a-zA-Z0-9]/g, '_')}.json`);

function load(jid) {
  if (cache.has(jid)) return cache.get(jid);
  let arr = [];
  try { arr = JSON.parse(fs.readFileSync(fileOf(jid), 'utf8')); if (!Array.isArray(arr)) arr = []; } catch { /* جروب جديد أو ملف بايظ */ }
  cache.set(jid, arr);
  return arr;
}

function append(jid, { id, name, text, ts, bot = false }) {
  const arr = load(jid);
  arr.push({ id, name, text: String(text || '').slice(0, cfg.memory.maxChars), ts: ts || Math.floor(Date.now() / 1000), bot });
  if (arr.length > cfg.memory.keep) arr.splice(0, arr.length - cfg.memory.keep);
  dirty.add(jid);
}

const recent = (jid, n = cfg.memory.contextMessages) => load(jid).slice(-n);
const size = (jid) => load(jid).length;

function flush() {
  if (!dirty.size) return;
  fs.mkdirSync(dir, { recursive: true });
  for (const jid of dirty) {
    try {
      const f = fileOf(jid);
      fs.writeFileSync(`${f}.tmp`, JSON.stringify(load(jid)));
      fs.renameSync(`${f}.tmp`, f);
    } catch (e) { log.error('memory.flush', e); }
  }
  dirty.clear();
}

function reset(jid) { cache.set(jid, []); dirty.add(jid); flush(); }

function start() {
  setInterval(flush, 3000).unref();
  process.on('exit', flush);
}

module.exports = { append, recent, size, reset, flush, start };
