'use strict';
// مين المقصود بالأمر: منشن أو reply على رسالته
const settings = require('../config/settings');
const state = require('../core/state');
const ident = require('./identity');
const { unwrap } = require('./fingerprint');

function contextInfoOf(message) {
  const m = unwrap(message);
  if (!m) return null;
  for (const k of ['extendedTextMessage', 'imageMessage', 'videoMessage', 'documentMessage', 'audioMessage', 'stickerMessage']) if (m[k]?.contextInfo) return m[k].contextInfo;
  return null;
}

function ownerIds() {
  return { numbers: settings.ownerNumbers, lids: [...settings.ownerLids, ...state.get('ownerLids', [])].map(ident.normId) };
}
function isOwnerIds(ids) {
  const o = ownerIds();
  return ids.some((i) => i.endsWith('@lid') ? o.lids.includes(i) : o.numbers.includes(ident.numOf(i)));
}

async function resolve(sock, msg) {
  const ci = contextInfoOf(msg.message) || {};
  let jids = [...(ci.mentionedJid || [])];
  if (!jids.length && ci.quotedMessage && ci.participant) jids = [ci.participant];
  const bot = [sock.user?.id, sock.user?.lid].filter(Boolean).map(ident.normId);
  const out = [];
  for (const j of [...new Set(jids)]) {
    if (bot.includes(ident.normId(j))) continue;
    const ids = await ident.expand(sock, [j]);
    out.push({ ids, mentionJid: j, label: ident.mentionText(j), owner: isOwnerIds(ids) });
  }
  return out;
}

module.exports = { contextInfoOf, resolve, isOwnerIds };
