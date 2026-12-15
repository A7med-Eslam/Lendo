'use strict';
// يستقبل الرسايل، يتعرف على الأوامر (!) ويتأكد من الصلاحيات، وينفذ
const settings = require('../config/settings');
const cfgStudy = require('../config/study');
const state = require('./state');
const log = require('./logger');
const output = require('./output');
const registry = require('./registry');
const assistant = require('../study/assistant');
const pipeline = require('../chat/pipeline');

const seen = new Set();

function unwrap(message) {
  let m = message;
  for (let i = 0; i < 3 && m; i++) {
    if (m.ephemeralMessage) m = m.ephemeralMessage.message;
    else if (m.viewOnceMessage) m = m.viewOnceMessage.message;
    else if (m.documentWithCaptionMessage) m = m.documentWithCaptionMessage.message;
    else break;
  }
  return m;
}

function extractText(msg) {
  const m = unwrap(msg.message);
  if (!m) return '';
  return m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || m.videoMessage?.caption || '';
}

const numFrom = (j) => String(j || '').split('@')[0].split(':')[0];
const isPn = (j) => /@s\.whatsapp\.net$/.test(j || '');
const isLid = (j) => /@lid$/.test(j || '');
const normLid = (j) => String(j).replace(/:\d+@/, '@');

// مين اللي بعت؟ (واتساب بيبعت أحيانًا LID بدل الرقم)
async function resolveSender(sock, msg) {
  const key = msg.key;
  const isGroup = key.remoteJid.endsWith('@g.us');
  const primary = isGroup ? key.participant : key.remoteJid;
  const alt = isGroup ? key.participantAlt : key.remoteJidAlt;
  let pn = isPn(primary) ? numFrom(primary) : isPn(alt) ? numFrom(alt) : null;
  const lidRaw = [primary, alt].find(isLid);
  const lid = lidRaw ? normLid(lidRaw) : null;
  if (!pn && lid) {
    try {
      const r = await sock.signalRepository.lidMapping.getPNForLID(lid);
      if (r) pn = numFrom(r);
    } catch { /* مفيش ربط معروف */ }
  }
  return { isGroup, jid: primary, alt, pn, lid };
}

function isOwner(s) {
  if (s.pn && settings.ownerNumbers.includes(s.pn)) {
    if (s.lid) { // نتعلم الـ LID بتاع الأونر لوحدنا
      const known = state.get('ownerLids', []);
      if (!known.includes(s.lid)) state.set('ownerLids', [...known, s.lid]);
    }
    return true;
  }
  if (s.lid && [...settings.ownerLids, ...state.get('ownerLids', [])].includes(s.lid)) return true;
  return false;
}

async function replyTo(cmd, ctx, text, where) {
  where = where || cmd.reply || 'log';
  if (where === 'owner') return output.toOwner(text);
  if (where === 'here') return output.sendText(ctx.jid, text);
  return output.sendText(state.get('logGroup') || ctx.jid, text); // 'log'
}

// رسالة عادية (مش أمر) في الخاص من الأونر => المساعد (تذكيرات، مواعيد، ملخص...)
async function handleChat({ sock, readSock, msg, jid, text }) {
  if (!text || jid.endsWith('@g.us')) return;
  const id = msg.key.id;
  if (seen.has(id)) return;
  seen.add(id);
  if (seen.size > 500) seen.delete(seen.values().next().value);
  if (state.get('handledIds', []).includes(id)) return;
  const ts = Number(msg.messageTimestamp?.toString?.() ?? msg.messageTimestamp) || 0;
  if (ts && Date.now() / 1000 - ts > cfgStudy.assistant.maxMessageAgeHours * 3600) return;
  const sender = await resolveSender(readSock || sock, msg);
  if (!isOwner(sender)) return;
  state.set('handledIds', [...state.get('handledIds', []), id].slice(-100));
  await assistant.handle({ text, ts, reply: (t) => output.sendText(jid, t) });
}

async function handleOne({ sock, readSock, msg }) {
  if (!msg.message || msg.key.fromMe) return;
  const jid = msg.key.remoteJid;
  if (!jid || jid.endsWith('@broadcast') || jid.endsWith('@newsletter')) return;

  const text = extractText(msg).trim();
  if (jid.endsWith('@g.us')) { // كل رسالة جروب: إدارة + دردشة (الأوامر بتكمّل تحت)
    try { await pipeline.onGroupMessage({ sock, msg, text }); } catch (e) { log.error('pipeline', e); }
  }
  if (!text.startsWith(settings.prefix)) return handleChat({ sock, readSock, msg, jid, text });

  const id = msg.key.id;
  if (seen.has(id)) return;
  seen.add(id);
  if (seen.size > 500) seen.delete(seen.values().next().value);
  if (state.get('handledIds', []).includes(id)) return;

  const ts = Number(msg.messageTimestamp?.toString?.() ?? msg.messageTimestamp) || 0;
  if (ts && Date.now() / 1000 - ts > settings.maxCommandAgeSec) return; // أمر قديم

  const body = text.slice(settings.prefix.length).trim();
  const [nameRaw, ...args] = body ? body.split(/\s+/) : ['help'];
  const cmd = registry.find(nameRaw);
  if (!cmd) return;

  const sender = await resolveSender(readSock || sock, msg);
  const owner = isOwner(sender);
  if (cmd.ownerOnly && !owner) return;
  if (cmd.dmOnly && sender.isGroup && !owner) return;

  state.set('handledIds', [...state.get('handledIds', []), id].slice(-100));

  const ctx = {
    sock, msg, jid, isGroup: sender.isGroup, sender, isOwner: owner, args, name: cmd.name, text,
    reply: (t, where) => replyTo(cmd, ctx, t, where),
  };

  if (cmd.groupOnly && !ctx.isGroup) return ctx.reply('⚠️ الأمر ده بيتكتب جوه جروب.', 'here');

  // أي أمر في جروب: البوت بيمسح رسالة الأمر (إلا لو الأمر طلب غير كده)
  if (ctx.isGroup && !cmd.keepMessage) {
    output.deleteMessage(msg.key).catch((e) => log.warn(`تعذر مسح رسالة الأمر (البوت مش أدمن؟): ${e.message}`));
  }

  try {
    await cmd.run(ctx);
  } catch (e) {
    log.error(`خطأ في الأمر !${cmd.name}`, e);
    ctx.reply(`⚠️ حصل خطأ في تنفيذ !${cmd.name}: ${e.message}`).catch(() => {});
  }
}

async function onMessages({ sock, readSock, messages, type }) {
  if (type !== 'notify') return;
  for (const msg of messages) {
    try { await handleOne({ sock, readSock, msg }); } catch (e) { log.error('router', e); }
  }
}

module.exports = { onMessages, resolveSender, isOwner };
