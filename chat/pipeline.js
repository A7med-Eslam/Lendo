'use strict';
// كل رسالة جروب بتعدّي من هنا: 1) إدارة (حظر/تايم أوت/منع/ريأكت/سبام) 2) دردشة لو الوضع مفعّل والرسالة ليندو
const db = require('../core/db');
const log = require('../core/logger');
const output = require('../core/output');
const cfg = require('../config/chat');
const { normName } = require('../study/groups');
const ident = require('./identity');
const groupinfo = require('./groupinfo');
const fingerprint = require('./fingerprint');
const moderation = require('./moderation');
const memory = require('./memory');
const persona = require('./persona');
const { contextInfoOf } = require('./targets');

const seen = new Set();
const lastReply = new Map();
const replyStamps = new Map();
const busy = new Set();
let warnedKeys = 0;

const isEnabled = (jid) => !!db.get('SELECT 1 AS x FROM chat_groups WHERE jid = ? AND enabled = 1', jid);
const setEnabled = (jid, on) => db.run('INSERT INTO chat_groups (jid, enabled, updated_ts) VALUES (?, ?, ?) ON CONFLICT (jid) DO UPDATE SET enabled = excluded.enabled, updated_ts = excluded.updated_ts', jid, on ? 1 : 0, Math.floor(Date.now() / 1000));

const nameRe = new RegExp(`(^|[^\\p{L}\\p{N}])(${cfg.reply.names.map((n) => normName(n)).join('|')})($|[^\\p{L}\\p{N}])`, 'u');
const ALL_RE = /(^|\s)@(all|everyone|الكل)(\s|$|[.,!؟?،])/i;

const describe = (a) => (a.text?.trim() ? a.text.trim() : `[${a.type}]`);

function addressedToBot({ sock, ci, text }) {
  const bot = [sock.user?.id, sock.user?.lid].filter(Boolean).map(ident.normId);
  if ((ci?.mentionedJid || []).some((j) => bot.includes(ident.normId(j)))) return true;
  if (ci?.quotedMessage && bot.includes(ident.normId(ci.participant))) return true;
  return nameRe.test(normName(text));
}

function isMentionAll(ci, text, size) {
  if (ALL_RE.test(text)) return true;
  const n = ci?.mentionedJid?.length || 0;
  return n >= Math.max(5, Math.ceil((size || 0) * 0.8));
}

function rateOk(jid) {
  const now = Date.now();
  if (now - (lastReply.get(jid) || 0) < cfg.reply.minGapMs) return false;
  const arr = (replyStamps.get(jid) || []).filter((t) => now - t < 60000);
  replyStamps.set(jid, arr);
  return arr.length < cfg.reply.maxPerMinute;
}

async function chatReply({ sock, msg, jid, analysis, name }) {
  if (busy.has(jid)) return;
  busy.add(jid);
  try {
    const text = analysis.text.trim();
    const lines = memory.recent(jid, cfg.memory.contextMessages + 1).slice(0, -1); // من غير الرسالة نفسها
    let answer;
    try {
      answer = await persona.reply(lines, { name, text });
    } catch (e) {
      if (!e.attempts || e.attempts.every((a) => a.skipped === 'no_key')) {
        if (warnedKeys++ < 1) log.warn('الدردشة: مفيش مفاتيح CHAT_GROQ_API_KEYS / CHAT_MISTRAL_API_KEYS (منفصلة عن المذاكرة)');
      } else log.warn(`الدردشة: الـ AI فشل: ${e.message}`);
      return;
    }
    if (!answer) return;
    await output.typing(jid, Math.min(cfg.reply.typingMaxMs, cfg.reply.typingBaseMs + answer.length * cfg.reply.typingPerChar));
    await output.sendText(jid, answer, {}, { quoted: msg });
    const now = Date.now();
    lastReply.set(jid, now);
    replyStamps.set(jid, [...(replyStamps.get(jid) || []), now]);
    memory.append(jid, { id: `bot${now}`, name: 'ليندو', text: answer, bot: true });
  } catch (e) {
    log.error('chatReply', e);
  } finally { busy.delete(jid); }
}

async function onGroupMessage({ sock, msg, text }) {
  const jid = msg.key.remoteJid;
  if (!jid?.endsWith('@g.us') || msg.key.fromMe || !msg.message) return;
  const id = msg.key.id;
  if (seen.has(id)) return;
  seen.add(id);
  if (seen.size > 1000) seen.delete(seen.values().next().value);

  const router = require('../core/router'); // lazy: الراوتر بيستورد البايب لاين
  const analysis = fingerprint.analyze(msg.message);
  const sender = await router.resolveSender(sock, msg);
  const owner = router.isOwner(sender);
  const ids = await ident.expand(sock, [msg.key.participant, msg.key.participantAlt]);
  const info = await groupinfo.get(sock, jid);
  const isAdmin = groupinfo.isAdmin(info, ids);

  const mod = await moderation.moderate({ jid, msg, ids, owner, isAdmin, botAdmin: info ? info.botAdmin : undefined, analysis });
  if (mod.deleted) return;

  if (!isEnabled(jid)) return;
  const t = analysis.text || text || '';
  const name = msg.pushName || null;
  memory.append(jid, { id, name: owner ? 'المالك' : name, text: t.trim() || `[${analysis.type}]`, ts: Number(msg.messageTimestamp?.toString?.() ?? msg.messageTimestamp) || undefined });

  if (!t.trim() || t.trim().startsWith('!')) return; // ردود الدردشة على النص بس، والأوامر ليها طريقها
  const ci = contextInfoOf(msg.message);
  if (isMentionAll(ci, t, info?.size)) return; // @all مبيتردش عليه
  if (!addressedToBot({ sock, ci, text: t })) return;
  const ts = Number(msg.messageTimestamp?.toString?.() ?? msg.messageTimestamp) || 0;
  if (ts && Date.now() / 1000 - ts > cfg.reply.maxAgeSec) return;
  if (!rateOk(jid)) return;
  await chatReply({ sock, msg, jid, analysis: { ...analysis, text: t }, name });
}

const events = {
  'group-participants.update': (u) => groupinfo.invalidate(u?.id),
  'groups.update': (list) => { for (const g of list || []) if (g.id) groupinfo.invalidate(g.id); },
};

module.exports = { onGroupMessage, isEnabled, setEnabled, events, describe };
