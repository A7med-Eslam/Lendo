'use strict';
// الدخول الفعلي للبوت (بيتشغل بواسطة index.js)
const settings = require('../config/settings');
const log = require('./logger');
const state = require('./state');
const sessions = require('./sessions');
const router = require('./router');
const db = require('./db');
const groups = require('../study/groups');
const listener = require('../study/listener');
const scheduler = require('../study/scheduler');
const reminders = require('../study/reminders');
const pipeline = require('../chat/pipeline');
const moderation = require('../chat/moderation');
const chatMemory = require('../chat/memory');
const events = require('../study/events');
const output = require('./output');
const registry = require('./registry');
const announcer = require('./announcer');
const updater = require('./updater');
const pkg = require('../package.json');
const { date12 } = require('./time');

// البوت ميقعش لأي error غير متوقع، لكن لو الأخطاء اتكررت بسرعة نخرج ونخلي الـ supervisor يعيد التشغيل
const errorStamps = [];
function onFatalish(kind, e) {
  log.error(kind, e);
  const now = Date.now();
  errorStamps.push(now);
  while (errorStamps.length && now - errorStamps[0] > 60000) errorStamps.shift();
  if (errorStamps.length >= 10) { log.error('أخطاء كتير ورا بعض، إعادة تشغيل'); process.exit(1); }
}
process.on('uncaughtException', (e) => onFatalish('uncaughtException', e));
process.on('unhandledRejection', (e) => onFatalish('unhandledRejection', e));

// لو البوت فضل شغال 90 ثانية بعد التحديث، نعتبر التحديث سليم
let healthTimer = null;
function markHealthy() {
  const upd = state.get('update');
  if (upd && upd.status === 'verifying') {
    state.set('update', { ...upd, status: 'ok' });
    state.set('lastGoodVersion', pkg.version);
    updater.pruneBackups(2);
    log.info(`تم التحقق من تحديث v${pkg.version} ✅`);
  }
}

async function onBotOpen() {
  if (!healthTimer) healthTimer = setTimeout(markHealthy, 90000);
  await announcer.announce();
}

async function shutdown() {
  log.info('إيقاف البوت...');
  try { await Promise.race([output.drain(), new Promise((r) => setTimeout(r, 4000))]); } catch { /* ignore */ }
  await sessions.stopAll();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

function purgeOld() {
  try {
    const n = db.purgeSummarized(14, 30);
    if (n) log.info(`اتمسح ${n} رسالة قديمة`);
  } catch (e) { log.error('purgeOld', e); }
}

async function main() {
  log.info(`ليندو v${pkg.version} بيبدأ... (${date12()})`);
  if (!settings.ownerNumbers.length && !settings.ownerLids.length && !state.get('ownerLids', []).length) {
    log.warn('مفيش OWNER_NUMBER ولا OWNER_LIDS: ابعت !whoami في الخاص وحط الـ LID في OWNER_LIDS');
  }
  if (!state.get('trackedFiles')) state.set('trackedFiles', updater.listCodeFiles());
  db.init();
  groups.reloadWatched();
  registry.load();
  purgeOld();
  setInterval(purgeOld, 6 * 3600 * 1000).unref();
  reminders.start(); // التذكيرات شغالة حتى لو حسابك الشخصي مش مفعّل
  const syncJob = async () => {
    try {
      events.expirePending();
      await events.syncUnsynced();
      await events.refreshFromGcal({ force: true }); // أحداثك اليدوية + أي تعديل أو حذف إنت عملته في Google
      for (const n of events.takeNotes()) await require('./output').toOwner(n).catch(() => {});
    } catch (e) { log.error('syncJob', e); }
  };
  setInterval(syncJob, 10 * 60 * 1000).unref();
  setTimeout(syncJob, 45 * 1000).unref();
  moderation.start(); // إشعارات انتهاء التايم أوت
  chatMemory.start();
  await sessions.startSession({ name: 'bot', phone: settings.botPhone, onMessage: router.onMessages, onOpen: onBotOpen, events: pipeline.events });
  if (settings.enableMain) {
    // حسابك الشخصي: قراءة فقط. مفيش أي دالة إرسال متاحة عليه (sessions.makeReadOnly)
    await sessions.startSession({
      name: 'main', phone: settings.mainPhone, readOnly: true,
      onMessage: listener.onMessage, events: listener.events,
      onOpen: () => log.info(`جروبات متراقبة: ${groups.watchedList().length}`),
    });
    scheduler.start();
  } else {
    log.info('حسابك الشخصي مش مفعّل (ENABLE_MAIN=1 لتفعيل جزء المذاكرة)');
  }
}

main().catch((e) => { log.error('فشل بدء التشغيل', e); process.exit(1); });
