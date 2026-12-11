'use strict';
// التنبيهات الفورية في الخاص: @all من أدمن | اسمك اتذكر | رسالة عدّت 10 تفاعلات | ملف/فويس مهم من أدمن
// كل تنبيه بيتبعت مرة واحدة بس لكل رسالة، ومبيأثرش على الملخصات (الرسالة بتفضل متاحة للملخص الجاي).
const db = require('../core/db');
const log = require('../core/logger');
const output = require('../core/output');
const cfg = require('../config/study');
const groups = require('./groups');
const { time12 } = require('./format');

// نشيل التشكيل والتطويل الأول (وهما مش حروف)، وبعدين الرموز وعلامات الترقيم
const norm = (s) => groups.normName(s).replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
const aliases = cfg.alerts.nameAliases.map(norm).filter(Boolean);
const keywords = cfg.alerts.importantKeywords.map(norm).filter(Boolean);

const mentionsName = (text) => { const t = norm(text); return aliases.some((a) => t.includes(a)); };
const isImportantText = (text) => { const t = norm(text); return keywords.some((k) => t.includes(k)); };

const REASONS = {
  all: '@all من أدمن',
  name: 'اسمك اتذكر',
  reactions: 'رسالة عدّت حد التفاعلات',
  media: 'ملف أو فويس مهم من أدمن',
};

const deps = { retryMs: 60000, maxRetries: 5 };
const retries = new Map();
const parseMeta = (m) => { try { return m ? JSON.parse(m) : {}; } catch { return {}; } };
const clip = (s, n) => { s = String(s || '').trim(); return s.length > n ? `${s.slice(0, n)}…` : s; };

function bodyOf(row) {
  const meta = parseMeta(row.media_meta);
  const cap = clip(row.text, 700);
  switch (row.type) {
    case 'document': return `📄 ${meta.name || 'ملف'}${meta.pages ? ` (${meta.pages} صفحة)` : ''}${cap ? `\n${cap}` : ''}`;
    case 'voice': return `🎙️ فويس ${meta.seconds || '?'} ثانية${row.transcript ? `\n"${clip(row.transcript, 700)}"` : '\n(من غير تفريغ)'}`;
    case 'audio': return `🎧 ملف صوتي ${meta.seconds || '?'} ثانية`;
    case 'image': return `🖼️ صورة${cap ? `\n${cap}` : ''}`;
    case 'video': case 'gif': return `🎬 فيديو${cap ? `\n${cap}` : ''}`;
    case 'poll': return `📊 ${cap}`;
    default: return cap || `[${row.type}]`;
  }
}

function compose(row, kinds, extra) {
  const lines = [`🔔 *${kinds.map((k) => REASONS[k]).join(' + ')}*`, `📌 ${row.group_name}`];
  lines.push(`👤 ${row.sender_name || 'عضو'}${row.is_admin ? ' ⭐' : ''} • ${time12(row.ts)}`);
  if (kinds.includes('reactions') && extra.count) lines.push(`👍 ${extra.count} تفاعل${extra.top ? ` (${extra.top})` : ''}`);
  lines.push('', bodyOf(row));
  return lines.join('\n');
}

async function fire(row, kinds, extra = {}, retryKey) {
  const now = Math.floor(Date.now() / 1000);
  const fresh = kinds.filter((k) => Number(db.run('INSERT OR IGNORE INTO alerts_sent (group_jid, wa_id, kind, ts) VALUES (?, ?, ?, ?)', row.group_jid, row.wa_id, k, now).changes));
  if (!fresh.length) return false;
  try {
    if (!(await output.toOwner(compose(row, fresh, extra)))) throw new Error('مفيش أونر متحدد');
    retries.delete(retryKey);
    return true;
  } catch (e) {
    for (const k of fresh) db.run('DELETE FROM alerts_sent WHERE group_jid = ? AND wa_id = ? AND kind = ?', row.group_jid, row.wa_id, k);
    const n = (retries.get(retryKey) || 0) + 1;
    retries.set(retryKey, n);
    log.warn(`فشل إرسال تنبيه (${n}/${deps.maxRetries}): ${e.message}`);
    if (n < deps.maxRetries) setTimeout(() => extra.retry?.().catch(() => {}), deps.retryMs).unref?.();
    return false;
  }
}

const rowById = (id) => db.get(
  `SELECT m.*, w.name AS group_name FROM messages m JOIN watched_groups w ON w.jid = m.group_jid WHERE m.id = ?`, id);

async function checkMessage(id) {
  const row = rowById(id);
  if (!row || row.deleted || row.from_me) return false;
  const meta = parseMeta(row.media_meta);
  const kinds = [];
  if (row.is_admin && row.mentions_all) kinds.push('all');
  const hay = [row.text, row.transcript, meta.name].filter(Boolean).join(' ');
  if (row.mentions_me || mentionsName(hay)) kinds.push('name');
  if (cfg.alerts.adminMedia && row.is_admin && ['document', 'voice', 'image', 'video'].includes(row.type)
    && (row.type === 'document' || isImportantText(hay))) kinds.push('media');
  if (!kinds.length) return false;
  return fire(row, kinds, { retry: () => checkMessage(id) }, `m${id}`);
}

async function checkReactions(groupJid, waId) {
  const n = Number(db.get('SELECT COUNT(*) AS n FROM reactions WHERE group_jid = ? AND wa_id = ?', groupJid, waId).n);
  if (n <= cfg.alerts.reactionThreshold) return false;
  const row = db.get(`SELECT m.*, w.name AS group_name FROM messages m JOIN watched_groups w ON w.jid = m.group_jid
                      WHERE m.group_jid = ? AND m.wa_id = ?`, groupJid, waId);
  if (!row || row.deleted) return false;
  const emojis = db.all('SELECT emoji, COUNT(*) AS c FROM reactions WHERE group_jid = ? AND wa_id = ? GROUP BY emoji ORDER BY c DESC LIMIT 4', groupJid, waId);
  const top = emojis.map((e) => `${e.emoji}×${e.c}`).join(' ');
  return fire(row, ['reactions'], { count: n, top, retry: () => checkReactions(groupJid, waId) }, `r${row.id}`);
}

// آخر 24 ساعة، حسب النوع
function recentCounts() {
  const since = Math.floor(Date.now() / 1000) - 86400;
  const out = {};
  for (const r of db.all('SELECT kind, COUNT(*) AS n FROM alerts_sent WHERE ts >= ? GROUP BY kind', since)) out[r.kind] = Number(r.n);
  return out;
}

module.exports = { checkMessage, checkReactions, mentionsName, isImportantText, recentCounts, deps, REASONS, compose };
