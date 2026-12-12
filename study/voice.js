'use strict';
// الفويس: تحميل (سلبي، من غير أي إرسال) -> تفريغ -> حفظ النص -> فحص التنبيهات
const db = require('../core/db');
const log = require('../core/logger');
const cfg = require('../config/study');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let B = null;

// قابلة للاستبدال في الاختبارات
const deps = {
  // تحميل الفويس بدون ctx => مفيش طلب إعادة رفع (ده كان هيبعت حاجة لتليفونك)
  download: async (msg) => {
    B = B || await import('@whiskeysockets/baileys');
    return B.downloadMediaMessage(msg, 'buffer', {});
  },
  transcribe: (buf, opts) => require('../ai/transcribe').transcribe(buf, opts),
};

const queue = [];
let working = false;
let inflight = 0;

async function processJob({ id, msg, seconds, size, mime }) {
  let transcript = '';
  if (seconds && seconds > cfg.voice.maxSeconds) log.info(`فويس ${seconds}ث أطول من الحد، مش هتفرّغ`);
  else if (size && size > cfg.voice.maxBytes) log.info('فويس كبير، مش هتفرّغ');
  else {
    try {
      const buf = await deps.download(msg);
      transcript = await deps.transcribe(buf, { seconds: seconds || 0, mime: mime || 'audio/ogg' });
    } catch (e) {
      log.warn(`تفريغ الفويس فشل: ${e.message}`);
    }
  }
  if (transcript) db.run('UPDATE messages SET transcript = ? WHERE id = ?', transcript, id);
  await require('./alerts').checkMessage(id); // الفحص بعد التفريغ دايمًا
  require('./extractor').scan(id); // وفويس الأدمن ممكن يكون فيه ميعاد
}

async function pump() {
  if (working) return;
  working = true;
  try {
    while (queue.length) {
      const job = queue.shift();
      try { await processJob(job); } catch (e) { log.error('voice', e); } finally { inflight--; }
    }
  } finally { working = false; }
}

function enqueue(job) { inflight++; queue.push(job); pump(); }

// الملخص بيستنى الفويسات اللي لسه بتتفرّغ عشان نصها يدخل فيه
async function waitIdle(timeoutMs = cfg.voice.waitIdleMs) {
  const t0 = Date.now();
  while (inflight > 0 && Date.now() - t0 < timeoutMs) await sleep(300);
}

module.exports = { enqueue, waitIdle, deps, pending: () => inflight };
