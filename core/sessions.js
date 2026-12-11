'use strict';
// إدارة اتصالات واتساب (Baileys). كل حساب = session باسم.
// - name: 'bot'  (حساب ليندو، بيبعت ويستقبل)
// - readOnly: true  (حسابك الشخصي لجزء المذاكرة: قراءة فقط، مفيش أي دالة إرسال بتتعرّض منه)
const fs = require('fs');
const path = require('path');
const pino = require('pino');
const { DATA_DIR } = require('../config/settings');
const log = require('./logger');

let qrcode = null;
try { qrcode = require('qrcode-terminal'); } catch { /* مش متسطبة */ }

const silent = pino({ level: 'silent' });
const sessions = new Map();
let B = null;

async function baileys() {
  if (!B) B = await import('@whiskeysockets/baileys'); // Baileys v7 ESM
  return B;
}

// حسابك الشخصي: واجهة قراءة فقط. أي دالة مش في القايمة دي بترمي خطأ، فمستحيل يتبعت منه أي حاجة.
const READ_ONLY_ALLOWED = new Set(['ev', 'user', 'authState', 'signalRepository', 'groupFetchAllParticipating', 'groupMetadata']);

function makeReadOnly(sock) {
  return new Proxy({}, {
    get(_, prop) {
      if (typeof prop === 'symbol' || prop === 'then') return undefined;
      if (READ_ONLY_ALLOWED.has(prop)) {
        const v = sock[prop];
        return typeof v === 'function' ? v.bind(sock) : v;
      }
      return () => { throw new Error(`READ_ONLY: الحساب ده قراءة فقط (${String(prop)} ممنوعة)`); };
    },
    set() { throw new Error('READ_ONLY: ممنوع تعديل الاتصال'); },
  });
}

async function startSession({ name, phone, readOnly = false, onMessage, onOpen, onClose, events = {} }) {
  const session = {
    name, readOnly, sock: null, status: 'connecting',
    connectedAt: null, attempts: 0, stopped: false, api: null,
  };
  sessions.set(name, session);

  const scheduleReconnect = (ms) => {
    if (session.stopped) return;
    log.info(`[${name}] إعادة اتصال بعد ${Math.round(ms / 1000)} ثانية`);
    setTimeout(() => connect().catch((e) => { log.error(`[${name}] فشل الاتصال`, e); scheduleReconnect(10000); }), ms);
  };

  async function connect() {
    const b = await baileys();
    const authDir = path.join(DATA_DIR, 'auth', name);
    fs.mkdirSync(authDir, { recursive: true });
    const { state, saveCreds } = await b.useMultiFileAuthState(authDir);

    const opts = {
      auth: { creds: state.creds, keys: b.makeCacheableSignalKeyStore(state.keys, silent) },
      logger: silent,
      browser: b.Browsers.ubuntu('Chrome'),
      markOnlineOnConnect: false,
      syncFullHistory: false,
      generateHighQualityLinkPreview: false,
    };
    try { const { version } = await b.fetchLatestBaileysVersion(); if (version) opts.version = version; } catch { /* نستخدم الافتراضي */ }

    const sock = b.default(opts);
    session.sock = sock;
    session.api = readOnly ? makeReadOnly(sock) : sock;
    session.status = 'connecting';
    let pairingRequested = false;

    sock.ev.on('creds.update', async () => {
      try { await saveCreds(); } catch (e) { log.error(`[${name}] فشل حفظ الجلسة`, e); }
    });

    sock.ev.on('connection.update', async (u) => {
      if (session.sock !== sock) return;
      const { connection, lastDisconnect, qr } = u;

      // أول ربط: لو BOT_PHONE متحدد -> كود Pairing، ولو فاضي -> QR
      if (qr && !sock.authState.creds.registered) {
        if (!phone) {
          log.info(`📱 امسح الـ QR ده من واتساب ${readOnly ? 'حسابك الشخصي (قراءة فقط)' : 'حساب البوت'} لربط [${name}] (الأجهزة المرتبطة > ربط جهاز). بيتجدد كل شوية.`);
          if (qrcode) qrcode.generate(qr, { small: process.env.QR_FULL !== '1' });
          else log.warn('مكتبة qrcode-terminal مش متسطبة (npm install)');
        } else if (!pairingRequested) {
          pairingRequested = true;
          try {
            const code = await sock.requestPairingCode(phone);
            const pretty = String(code).match(/.{1,4}/g)?.join('-') || code;
            log.info(`🔑 كود ربط حساب [${name}]: ${pretty}  (واتساب > الأجهزة المرتبطة > ربط برقم الهاتف)`);
          } catch (e) { pairingRequested = false; log.error(`[${name}] فشل طلب كود الربط`, e); }
        }
      }

      if (connection === 'open') {
        session.status = 'open';
        session.connectedAt = Date.now();
        session.attempts = 0;
        log.info(`[${name}] متصل ✅ (${sock.user?.id || ''})`);
        try { await onOpen?.(session); } catch (e) { log.error(`[${name}] onOpen`, e); }
      }

      if (connection === 'close') {
        session.status = 'closed';
        const code = lastDisconnect?.error?.output?.statusCode;
        log.warn(`[${name}] الاتصال اتقفل (كود: ${code ?? 'غير معروف'})`);
        try { onClose?.(session, code); } catch { /* ignore */ }
        if (session.stopped) return;

        if (code === b.DisconnectReason.loggedOut) {
          session.status = 'logged_out';
          log.error(`[${name}] الجلسة اتسجل خروجها من واتساب. امسح data/auth/${name} وأعد الربط.`);
          return;
        }
        if (code === b.DisconnectReason.restartRequired) return scheduleReconnect(500);
        if (code === b.DisconnectReason.connectionReplaced) {
          log.warn(`[${name}] الجلسة اتفتحت من مكان تاني (نسخة تانية من البوت شغالة؟)`);
          return scheduleReconnect(30000);
        }
        session.attempts += 1;
        return scheduleReconnect(Math.min(60000, 2000 * 2 ** Math.min(session.attempts, 5)));
      }
    });

    sock.ev.on('messages.upsert', async (ev) => {
      if (session.sock !== sock || !onMessage) return;
      try {
        await onMessage({ session, sock: readOnly ? null : sock, readSock: session.api, messages: ev.messages, type: ev.type });
      } catch (e) { log.error(`[${name}] معالجة الرسايل`, e); }
    });

    for (const [evName, fn] of Object.entries(events)) {
      sock.ev.on(evName, async (payload) => {
        if (session.sock !== sock) return;
        try { await fn(payload, { session, readSock: session.api }); } catch (e) { log.error(`[${name}] ${evName}`, e); }
      });
    }
  }

  await connect();
  return session;
}

const get = (name) => sessions.get(name);

// الحسابات القراءة-فقط مبتتسلمش لأي كود بيبعت
function getSock(name) {
  const s = sessions.get(name);
  if (!s || !s.sock) throw new Error(`الحساب ${name} مش متصل`);
  if (s.readOnly) throw new Error(`الحساب ${name} قراءة فقط`);
  return s.sock;
}

// واجهة قراءة فقط (للجزء الدراسي لاحقًا)
function getReadApi(name) {
  const s = sessions.get(name);
  if (!s || !s.sock) throw new Error(`الحساب ${name} مش متصل`);
  return s.api;
}

async function stopAll() {
  for (const s of sessions.values()) {
    s.stopped = true;
    try { s.sock?.end(undefined); } catch { /* ignore */ }
  }
}

module.exports = { startSession, get, getSock, getReadApi, stopAll, makeReadOnly };
