'use strict';
// يقرأ رسايل جروبات الدفعة (حسابك الشخصي، قراءة فقط) ويحفظها في قاعدة البيانات. من غير أي AI ولا إرسال.
const db = require('../core/db');
const log = require('../core/logger');
const groups = require('./groups');
const { parse, looksLikeAll } = require('./parser');

const tsOf = (msg) => {
  const n = Number(msg.messageTimestamp?.toString?.() ?? msg.messageTimestamp);
  return Number.isFinite(n) && n > 0 ? n : Math.floor(Date.now() / 1000);
};
const stats = { captured: 0, edits: 0, revokes: 0, reactions: 0, lastAt: 0 };
let allHintLogged = 0;

async function handle(msg, readSock) {
  const jid = msg.key?.remoteJid;
  if (!jid || !jid.endsWith('@g.us') || !groups.isWatched(jid) || !msg.message) return;

  const p = parse(msg.message);
  if (!p) return;

  if (p.kind === 'edit') {
    const r = db.run('UPDATE messages SET text = ?, edited = 1 WHERE group_jid = ? AND wa_id = ?', p.text, jid, p.targetId);
    if (Number(r.changes)) stats.edits++;
    return;
  }
  if (p.kind === 'revoke') {
    const r = db.run('UPDATE messages SET deleted = 1 WHERE group_jid = ? AND wa_id = ?', jid, p.targetId);
    if (Number(r.changes)) stats.revokes++;
    return;
  }

  const meta = await groups.getMeta(readSock, jid);
  const fromMe = !!msg.key.fromMe;
  const sender = fromMe ? 'me' : groups.normId(msg.key.participant || '');
  const isAdmin = fromMe ? 0 : groups.isAdminOf(meta, msg.key.participant, msg.key.participantAlt) ? 1 : 0;
  const all = looksLikeAll(p, meta?.size) ? 1 : 0;

  if ((p.mentioned >= 3 || p.nonJidMentions) && allHintLogged < 5) { // بيساعدنا نظبط كشف @all
    allHintLogged++;
    log.info(`📣 رسالة فيها منشنز: mentioned=${p.mentioned} nonJid=${p.nonJidMentions} size=${meta?.size ?? '?'} => @all=${all ? 'نعم' : 'لا'}`);
  }

  const r = db.run(
    `INSERT OR IGNORE INTO messages (wa_id, group_jid, sender_jid, sender_name, ts, type, text, media_meta, is_admin, mentions_all, from_me)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    msg.key.id, jid, sender, fromMe ? 'أنا' : msg.pushName || null, tsOf(msg), p.type, p.text, p.meta, isAdmin, all, fromMe ? 1 : 0,
  );
  if (Number(r.changes)) { stats.captured++; stats.lastAt = Date.now(); }
}

async function onMessage({ readSock, messages, type }) {
  if (type !== 'notify') return; // 'append' = رسايل قديمة من المزامنة، منحفظهاش
  for (const msg of messages) {
    try { await handle(msg, readSock); } catch (e) { log.error('listener', e); }
  }
}

// التفاعلات (الرياكتس): بنحفظها عشان نعد الرسايل اللي عدت 10 لاحقًا
function onReaction(list) {
  for (const { key, reaction } of list || []) {
    const jid = key?.remoteJid;
    if (!jid || !groups.isWatched(jid) || !key.id) continue;
    const rk = reaction?.key || {};
    const reactor = rk.fromMe ? 'me' : groups.normId(rk.participant || rk.remoteJid || '');
    if (!reactor) continue;
    if (!reaction.text) {
      db.run('DELETE FROM reactions WHERE group_jid = ? AND wa_id = ? AND reactor = ?', jid, key.id, reactor);
    } else {
      const ts = Math.floor((Number(reaction.senderTimestampMs?.toString?.() ?? reaction.senderTimestampMs) || Date.now()) / 1000);
      db.run(
        `INSERT INTO reactions (group_jid, wa_id, reactor, emoji, ts) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (group_jid, wa_id, reactor) DO UPDATE SET emoji = excluded.emoji, ts = excluded.ts`,
        jid, key.id, reactor, reaction.text, ts,
      );
      stats.reactions++;
    }
  }
}

const events = {
  'messages.reaction': (list) => onReaction(list),
  'group-participants.update': (u) => groups.invalidate(u?.id),
  'groups.update': (list) => { for (const g of list || []) if (g.id) groups.invalidate(g.id); },
};

module.exports = { onMessage, onReaction, events, stats };
