'use strict';
// رسايل التشغيل على جروب اللوج: ملخص التحديث + إشعار الرجوع التلقائي
const state = require('./state');
const log = require('./logger');
const output = require('./output');
const changelog = require('./changelog');
const pkg = require('../package.json');
const { date12 } = require('./time');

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
    if (rb && !rb.announced && state.get('logGroup')) {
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

module.exports = { announce };
