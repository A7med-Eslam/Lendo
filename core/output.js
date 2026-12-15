'use strict';
// كل الرسايل الخارجة بتعدي من هنا: طابور + تأخير عشوائي + حد أقصى في الدقيقة (حماية الحساب من الحظر)
// قاعدة التوجيه: رد الأوامر والتقارير -> جروب Testing (toLog) | المذاكرة والملخصات -> الخاص (toOwner)
const sessions = require('./sessions');
const state = require('./state');
const settings = require('../config/settings');
const log = require('./logger');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.floor(Math.random() * (b - a));
let queue = Promise.resolve();
let last = 0;
const stamps = [];

function enqueue(fn) {
  const p = queue.then(async () => {
    const { maxPerMinute, minDelayMs, maxDelayMs } = settings.send;
    let now = Date.now();
    while (stamps.length && now - stamps[0] > 60000) stamps.shift();
    if (stamps.length >= maxPerMinute) await sleep(60000 - (now - stamps[0]) + 50);
    const wait = last + rand(minDelayMs, maxDelayMs) - Date.now();
    if (wait > 0) await sleep(wait);
    try { return await fn(); } finally { last = Date.now(); stamps.push(last); }
  });
  queue = p.catch(() => {});
  return p;
}

function openSock() {
  const s = sessions.get('bot');
  if (!s || s.status !== 'open') throw new Error('حساب البوت مش متصل دلوقتي');
  return s.sock;
}

// مسار سريع لأفعال الإدارة (مسح/ريأكشن/إعلان تايم أوت): أقل تأخير، وحد أعلى منفصل
let fastQueue = Promise.resolve();
let fastLast = 0;
const fastStamps = [];
function enqueueFast(fn) {
  const p = fastQueue.then(async () => {
    let now = Date.now();
    while (fastStamps.length && now - fastStamps[0] > 60000) fastStamps.shift();
    if (fastStamps.length >= settings.send.fastMaxPerMinute) await sleep(60000 - (now - fastStamps[0]) + 50);
    const wait = fastLast + rand(settings.send.fastMinDelayMs, settings.send.fastMaxDelayMs) - Date.now();
    if (wait > 0) await sleep(wait);
    try { return await fn(); } finally { fastLast = Date.now(); fastStamps.push(fastLast); }
  });
  fastQueue = p.catch(() => {});
  return p;
}

const sendText = (jid, text, extra = {}, opts) => enqueue(() => openSock().sendMessage(jid, { text, ...extra }, opts));
const deleteFast = (key) => enqueueFast(() => openSock().sendMessage(key.remoteJid, { delete: key }));
const reactFast = (jid, key, emoji) => enqueueFast(() => openSock().sendMessage(jid, { react: { text: emoji, key } }));
const sendFast = (jid, text, extra = {}) => enqueueFast(() => openSock().sendMessage(jid, { text, ...extra }));

// "بيكتب..." قبل الرد (بيخلي الرد طبيعي)
async function typing(jid, ms) {
  try {
    const sock = openSock();
    await sock.sendPresenceUpdate('composing', jid);
    await sleep(ms);
    await sock.sendPresenceUpdate('paused', jid);
  } catch { /* مش مهم */ }
}
const deleteMessage = (key) => enqueue(() => openSock().sendMessage(key.remoteJid, { delete: key }));

// جروب Testing. بيرجّع false لو لسه مش متحدد
async function toLog(text) {
  const jid = state.get('logGroup');
  if (!jid) { log.warn('جروب اللوج مش متحدد (استخدم !setlog جوه جروب Testing)'); return false; }
  await sendText(jid, text);
  return true;
}

// الخاص مع الأونر
async function toOwner(text) {
  const lid = [...settings.ownerLids, ...state.get('ownerLids', [])][0];
  const n = settings.ownerNumbers[0];
  const jid = lid || (n ? `${n}@s.whatsapp.net` : null);
  if (!jid) { log.warn('OWNER_NUMBER أو OWNER_LIDS مش متحدد'); return false; }
  await sendText(jid, text);
  return true;
}

const drain = () => Promise.all([queue, fastQueue]);

module.exports = { sendText, deleteMessage, deleteFast, reactFast, sendFast, typing, toLog, toOwner, drain };
