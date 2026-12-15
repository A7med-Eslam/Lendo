'use strict';
// بيانات الجروبات من ناحية حساب البوت: هل هو أدمن؟ ومين الأدمنز؟ (كاش عشان منسألش واتساب كتير)
const log = require('../core/logger');
const { normId } = require('./identity');

const TTL = 10 * 60 * 1000;
const MIN_REFETCH = 2 * 60 * 1000;
const cache = new Map();
const warned = new Map();

const adminsOf = (participants) => {
  const s = new Set();
  for (const p of participants || []) if (p.admin || p.isAdmin || p.isSuperAdmin) for (const id of [p.id, p.lid, p.phoneNumber]) if (id) s.add(normId(id));
  return s;
};

async function get(sock, jid) {
  const now = Date.now();
  const c = cache.get(jid);
  if (c && !c.stale && now - c.at < TTL) return c;
  if (c && now - c.at < MIN_REFETCH) return c;
  try {
    const md = await sock.groupMetadata(jid);
    const admins = adminsOf(md.participants);
    const me = [sock.user?.id, sock.user?.lid].filter(Boolean).map(normId);
    const info = { at: now, subject: md.subject, size: md.size || md.participants?.length || 0, admins, botAdmin: me.some((i) => admins.has(i)) };
    cache.set(jid, info);
    return info;
  } catch (e) {
    if (now - (warned.get(jid) || 0) > 3600e3) { warned.set(jid, now); log.warn(`تعذر قراءة بيانات الجروب ${jid}: ${e.message}`); }
    return c || null;
  }
}

const invalidate = (jid) => { const c = cache.get(jid); if (c) c.stale = true; };
const isAdmin = (info, ids) => !!info && (ids || []).some((i) => info.admins.has(normId(i)));

module.exports = { get, invalidate, isAdmin };
