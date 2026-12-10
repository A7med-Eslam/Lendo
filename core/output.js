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

const sendText = (jid, text, extra = {}) => enqueue(() => openSock().sendMessage(jid, { text, ...extra }));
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

const drain = () => queue;

module.exports = { sendText, deleteMessage, toLog, toOwner, drain };
