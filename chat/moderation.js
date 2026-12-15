'use strict';
// الإدارة: حظر محتوى، تايم أوت (مسح رسايل الشخص طول المدة)، منع نوع رسايل، ريأكشن تلقائي، anti-spam.
// واتساب مفيهوش كتم عضو حقيقي، فالتايم أوت = البوت (كأدمن) بيمسح أي رسالة بتتبعت من الشخص طول المدة.
const db = require('../core/db');
const log = require('../core/logger');
const output = require('../core/output');
const cfg = require('../config/chat');
const usage = require('../ai/usage');
const ident = require('./identity');
const { TYPE_AR, fmtDuration } = require('./util');

const nowTs = () => Math.floor(Date.now() / 1000);
const windows = new Map(); // anti-spam: "group|user|type" -> [{t, key}]
const warnedNotAdmin = new Map();

const placeholders = (n) => Array.from({ length: n }, () => '?').join(',');

// ---------- حظر المحتوى ----------
function isBanned(fps) {
  if (!fps.length) return false;
  return !!db.get(`SELECT 1 AS x FROM banned_items WHERE hash IN (${placeholders(fps.length)}) LIMIT 1`, ...fps.map((f) => f.hash));
}
function addBans(fps) {
  let n = 0;
  for (const f of fps) n += Number(db.run('INSERT OR IGNORE INTO banned_items (kind, hash, preview, created_ts) VALUES (?, ?, ?, ?)', f.kind, f.hash, f.preview, nowTs()).changes);
  return n;
}
const removeBansByHash = (fps) => fps.reduce((n, f) => n + Number(db.run('DELETE FROM banned_items WHERE hash = ?', f.hash).changes), 0);
const removeBanById = (id) => Number(db.run('DELETE FROM banned_items WHERE id = ?', id).changes);
const listBans = () => db.all('SELECT * FROM banned_items ORDER BY id');

// ---------- أفعال على الأشخاص (لكل جروب) ----------
function addAction({ groupJid, ids, mentionJid, action, arg = null, seconds = null, reason = null }) {
  // نفس الفعل لنفس الشخص بيتبدل بدل ما يتكرر
  const old = db.all('SELECT id, user_ids FROM member_actions WHERE group_jid = ? AND action = ? AND IFNULL(arg, \'\') = ?', groupJid, action, arg || '');
  for (const o of old) if (ident.intersects(JSON.parse(o.user_ids), ids)) db.run('DELETE FROM member_actions WHERE id = ?', o.id);
  const until = seconds ? nowTs() + seconds : null;
  db.run('INSERT INTO member_actions (group_jid, user_ids, mention_jid, action, arg, until_ts, created_ts, reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    groupJid, JSON.stringify(ids), mentionJid, action, arg, until, nowTs(), reason);
  return until;
}

function userActions(groupJid, ids, now = nowTs()) {
  return db.all('SELECT * FROM member_actions WHERE group_jid = ? AND (until_ts IS NULL OR until_ts > ?)', groupJid, now)
    .filter((a) => ident.intersects(JSON.parse(a.user_ids), ids));
}

// شيل أفعال شخص (kinds: ['timeout','mute_type','target_emoji']، و arg اختياري)
function clearActions(groupJid, ids, kinds, arg = null) {
  let n = 0;
  for (const a of db.all('SELECT * FROM member_actions WHERE group_jid = ?', groupJid)) {
    if (!kinds.includes(a.action) || (arg && a.arg !== arg)) continue;
    if (ident.intersects(JSON.parse(a.user_ids), ids)) { db.run('DELETE FROM member_actions WHERE id = ?', a.id); n++; }
  }
  return n;
}

// ---------- anti-spam ----------
function trackSpam(groupJid, userKey, type, key, nowMs) {
  const k = `${groupJid}|${userKey}|${type}`;
  const arr = (windows.get(k) || []).filter((e) => nowMs - e.t < cfg.spam.windowSec * 1000);
  arr.push({ t: nowMs, key });
  windows.set(k, arr);
  if (arr.length >= cfg.spam.count) { windows.delete(k); return arr; }
  return null;
}

function strikeMinutes(userKey) {
  const day = usage.today();
  db.run('INSERT INTO spam_strikes (day, user_key, n) VALUES (?, ?, 1) ON CONFLICT (day, user_key) DO UPDATE SET n = n + 1', day, userKey);
  const n = Number(db.get('SELECT n FROM spam_strikes WHERE day = ? AND user_key = ?', day, userKey).n);
  db.run('DELETE FROM spam_strikes WHERE day < ?', day);
  return cfg.spam.timeoutMinutes[Math.min(n - 1, cfg.spam.timeoutMinutes.length - 1)];
}

const say = (jid, text, mentions) => output.sendFast(jid, text, mentions?.length ? { mentions } : {}).catch((e) => log.warn(`تعذر إرسال إعلان: ${e.message}`));
const mentionOf = (a) => ({ jid: a.mention_jid, text: ident.mentionText(a.mention_jid) });

function warnNotAdmin(groupJid) {
  const now = Date.now();
  if (now - (warnedNotAdmin.get(groupJid) || 0) < 6 * 3600e3) return;
  warnedNotAdmin.set(groupJid, now);
  output.toLog(`⚠️ لازم أبقى *أدمن* في الجروب ده عشان أقدر أمسح رسايل الناس (الحظر والتايم أوت والـ anti-spam): ${groupJid}`).catch(() => {});
}

/**
 * الفحص الرئيسي لكل رسالة في جروب.
 * ctx: { jid, msg, ids, owner, isAdmin, botAdmin, analysis }
 * بيرجّع { deleted, reacted, reason }
 */
async function moderate({ jid, msg, ids, owner, isAdmin, botAdmin, analysis }) {
  const res = { deleted: false, reacted: false, reason: null };
  if (owner) return res; // المالك مبيتعملوش حظر ولا تايم أوت ولا سبام
  const now = nowTs();
  let reason = null;
  if (isBanned(analysis.fps)) reason = 'banned';

  const acts = userActions(jid, ids, now);
  if (!reason && acts.some((a) => a.action === 'timeout')) reason = 'timeout';
  if (!reason && acts.some((a) => a.action === 'mute_type' && analysis.tags.has(a.arg))) reason = 'mute';

  const tgt = acts.find((a) => a.action === 'target_emoji');
  if (tgt && !reason) { output.reactFast(jid, msg.key, tgt.arg).catch((e) => log.warn(`تعذر الريأكت: ${e.message}`)); res.reacted = true; }

  let burst = null;
  if (!reason && !isAdmin) {
    const userKey = ident.keyOf(ids);
    burst = trackSpam(jid, userKey, analysis.type, msg.key, Date.now());
    if (burst) {
      const minutes = strikeMinutes(userKey);
      const mentionJid = msg.key.participant;
      addAction({ groupJid: jid, ids, mentionJid, action: 'timeout', seconds: minutes * 60, reason: 'spam' });
      say(jid, `⚠️ يا ${ident.mentionText(mentionJid)} بتعمل سبام (${cfg.spam.count} ${TYPE_AR[analysis.type] || 'رسالة'} في ${cfg.spam.windowSec} ثانية)، واخد تايم أوت ل ${fmtDuration(minutes * 60)}.`, [mentionJid]);
      reason = 'spam';
    }
  }

  if (!reason) return res;
  res.reason = reason;
  if (botAdmin === false) { warnNotAdmin(jid); return res; }
  const keys = burst ? burst.map((e) => e.key) : [msg.key];
  for (const k of keys) output.deleteFast(k).catch((e) => log.warn(`تعذر مسح رسالة: ${e.message}`));
  res.deleted = true;
  return res;
}

// إشعار انتهاء التايم أوت/المنع (بيتفحص كل شوية، وبيعوّض بعد أي restart)
async function tick(now = nowTs()) {
  const rows = db.all("SELECT * FROM member_actions WHERE until_ts IS NOT NULL AND until_ts <= ? AND action IN ('timeout','mute_type') ORDER BY until_ts LIMIT 20", now);
  for (const a of rows) {
    const m = a.mention_jid ? mentionOf(a) : null;
    try {
      if (m) {
        const text = a.action === 'timeout' ? `✅ يا ${m.text} خلص التايم أوت، ارجع براحتك.` : `✅ اتفك المنع عن ${m.text}.`;
        await output.sendFast(a.group_jid, text, { mentions: [m.jid] });
      }
      db.run('DELETE FROM member_actions WHERE id = ?', a.id);
    } catch (e) { log.warn(`تعذر إشعار انتهاء التايم أوت (هيتعاد): ${e.message}`); break; }
  }
  const t = Date.now();
  for (const [k, arr] of windows) if (!arr.length || t - arr[arr.length - 1].t > cfg.spam.windowSec * 1000) windows.delete(k);
  return rows.length;
}

function start() { setInterval(() => tick().catch((e) => log.error('moderation.tick', e)), 15000).unref(); }

module.exports = {
  isBanned, addBans, removeBansByHash, removeBanById, listBans, addAction, userActions, clearActions, moderate, tick, start, windows, say,
};
