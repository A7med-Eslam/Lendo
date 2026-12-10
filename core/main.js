'use strict';
// الدخول الفعلي للبوت (بيتشغل بواسطة index.js)
const settings = require('../config/settings');
const log = require('./logger');
const state = require('./state');
const sessions = require('./sessions');
const router = require('./router');
const output = require('./output');
const registry = require('./registry');
const changelog = require('./changelog');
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function withRetry(fn, tries = 3) {
  for (let i = 1; i <= tries; i++) {
    try { return await fn(); } catch (e) { log.warn(`محاولة ${i}/${tries} فشلت: ${e.message}`); if (i < tries) await sleep(5000); }
  }
  return false;
}

let announcing = false;
async function announce() {
  if (announcing) return;
  announcing = true;
  try {
    // 1) لو التحديث وقع واتعمل رجوع تلقائي
    const rb = state.get('lastRollback');
    if (rb && !rb.announced) {
      const ok = await withRetry(() => output.toLog(
        `⚠️ *التحديث v${rb.failedVersion} فشل* (البوت وقع أكتر من مرة بعده)\n↩️ رجعت تلقائيًا للإصدار v${rb.restoredVersion}.\n🕒 ${date12(new Date(rb.ts))}`));
      if (ok) state.set('lastRollback', { ...rb, announced: true });
    }

    // 2) ملخص التحديث (مرة واحدة بس لكل إصدار)
    const pending = state.get('pendingAnnounce');
    const last = state.get('lastAnnouncedVersion');
    if (pending || last !== pkg.version) {
      if (!state.get('logGroup')) { log.info('لسه مفيش جروب لوج (!setlog)، هأجّل ملخص التحديث'); return; }
      const ok = await withRetry(() => output.toLog(changelog.format(pending?.from || last || null, pkg.version)));
      if (ok) {
        state.set('pendingAnnounce', null);
        state.set('lastAnnouncedVersion', pkg.version);
      }
    }
  } catch (e) {
    log.error('announce', e);
  } finally {
    announcing = false;
  }
}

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
  await announce();
}

async function shutdown() {
  log.info('إيقاف البوت...');
  try { await Promise.race([output.drain(), new Promise((r) => setTimeout(r, 4000))]); } catch { /* ignore */ }
  await sessions.stopAll();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

async function main() {
  log.info(`ليندو v${pkg.version} بيبدأ... (${date12()})`);
  if (!settings.ownerNumbers.length && !settings.ownerLids.length && !state.get('ownerLids', []).length) {
    log.warn('مفيش OWNER_NUMBER ولا OWNER_LIDS: ابعت !whoami في الخاص وحط الـ LID في OWNER_LIDS');
  }
  if (!state.get('trackedFiles')) state.set('trackedFiles', updater.listCodeFiles());
  registry.load();
  await sessions.startSession({ name: 'bot', phone: settings.botPhone, onMessage: router.onMessages, onOpen: onBotOpen });
}

main().catch((e) => { log.error('فشل بدء التشغيل', e); process.exit(1); });
