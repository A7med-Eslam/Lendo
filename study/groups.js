'use strict';
// جروبات حسابك الشخصي: القايمة، المراقَب منها، ومعلومات الأدمنز (كاش عشان منسألش واتساب كتير)
const db = require('../core/db');
const log = require('../core/logger');

const META_TTL = 10 * 60 * 1000; // الكاش صالح 10 دقايق
const META_MIN_REFETCH = 5 * 60 * 1000; // مفيش تحديث لنفس الجروب أسرع من كده
const LIST_TTL = 5 * 60 * 1000;

let watched = new Map(); // jid -> name
const meta = new Map(); // jid -> { at, subject, size, admins:Set, stale }
let listCache = { at: 0, items: [] };
const warnedAt = new Map();

const normId = (j) => String(j || '').replace(/:\d+@/, '@');
const normName = (s) => String(s || '').toLowerCase()
  .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // تشكيل وتطويل
  .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .replace(/\s+/g, ' ').trim();

function reloadWatched() {
  watched = new Map(db.all('SELECT jid, name FROM watched_groups').map((r) => [r.jid, r.name]));
  return watched.size;
}
const isWatched = (jid) => watched.has(jid);
const watchedList = () => [...watched.entries()].map(([jid, name]) => ({ jid, name }));

function adminsOf(participants) {
  const admins = new Set();
  for (const p of participants || []) {
    if (p.admin || p.isAdmin || p.isSuperAdmin) for (const id of [p.id, p.lid, p.phoneNumber]) if (id) admins.add(normId(id));
  }
  return admins;
}

function seed(md, at = Date.now()) {
  meta.set(md.id, { at, subject: md.subject, size: md.size || md.participants?.length || 0, admins: adminsOf(md.participants) });
}

async function getMeta(readSock, jid) {
  const now = Date.now();
  const c = meta.get(jid);
  if (c && !c.stale && now - c.at < META_TTL) return c;
  if (c && now - c.at < META_MIN_REFETCH) return c;
  try {
    const md = await readSock.groupMetadata(jid);
    seed({ ...md, id: jid }, now);
    return meta.get(jid);
  } catch (e) {
    if (now - (warnedAt.get(jid) || 0) > 3600e3) { warnedAt.set(jid, now); log.warn(`تعذر قراءة بيانات الجروب ${jid}: ${e.message}`); }
    return c || null;
  }
}

const invalidate = (jid) => { const c = meta.get(jid); if (c) c.stale = true; };
const isAdminOf = (c, ...ids) => !!c && ids.filter(Boolean).some((i) => c.admins.has(normId(i)));

async function allGroups(readSock, { force = false } = {}) {
  if (!force && Date.now() - listCache.at < LIST_TTL && listCache.items.length) return listCache.items;
  const all = await readSock.groupFetchAllParticipating();
  const now = Date.now();
  const items = [];
  for (const g of Object.values(all)) {
    if (g.isCommunity) continue; // الجروب الأب بتاع المجتمع مفيهوش رسايل
    seed(g, now);
    items.push({ jid: g.id, name: g.subject || g.id, size: g.size || g.participants?.length || 0 });
  }
  items.sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  listCache = { at: now, items };
  return items;
}

const findByName = (items, query) => {
  const q = normName(query);
  if (!q) return [];
  const exact = items.filter((g) => normName(g.name) === q);
  return exact.length ? exact : items.filter((g) => normName(g.name).includes(q));
};

function addWatched(jid, name) {
  db.run('INSERT INTO watched_groups (jid, name, added_ts) VALUES (?, ?, ?) ON CONFLICT (jid) DO UPDATE SET name = excluded.name', jid, name, Math.floor(Date.now() / 1000));
  reloadWatched();
}
function removeWatched(jid) {
  db.run('DELETE FROM watched_groups WHERE jid = ?', jid);
  reloadWatched();
}

module.exports = {
  reloadWatched, isWatched, watchedList, getMeta, invalidate, isAdminOf, allGroups, findByName,
  addWatched, removeWatched, normId, normName,
};
