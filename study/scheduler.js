'use strict';
// جدولة الملخصات (بتوقيت القاهرة): 12ص 8ص 12م 5م 10م + ملخص كل 100 رسالة (مع تخطي أقرب ميعاد) + فترة هدوء + تعويض بعد الـ restart
const db = require('../core/db');
const state = require('../core/state');
const log = require('../core/logger');
const output = require('../core/output');
const sessions = require('../core/sessions');
const cfg = require('../config/study');
const { TZ } = require('../config/settings');

const pad = (n) => String(n).padStart(2, '0');
const hoursSorted = () => cfg.slotHours.slice().sort((a, b) => a - b);

function cairoParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(date);
  const g = (t) => Number(parts.find((p) => p.type === t).value);
  const [y, m, d, hour, minute] = [g('year'), g('month'), g('day'), g('hour') % 24, g('minute')];
  return { date: `${y}-${pad(m)}-${pad(d)}`, y, m, d, hour, minute, nowMin: hour * 60 + minute };
}

const keyOf = (date, hour) => `${date}T${pad(hour)}`;

function latestSlot(p) {
  let best = hoursSorted()[0];
  for (const h of hoursSorted()) if (h * 60 <= p.nowMin) best = h;
  return { hour: best, key: keyOf(p.date, best), minutesLate: p.nowMin - best * 60 };
}

function nextSlot(p) {
  const hs = hoursSorted();
  const h = hs.find((x) => x * 60 > p.nowMin);
  if (h !== undefined) return { hour: h, key: keyOf(p.date, h) };
  const tomorrow = new Date(Date.UTC(p.y, p.m - 1, p.d + 1)).toISOString().slice(0, 10);
  return { hour: hs[0], key: keyOf(tomorrow, hs[0]) };
}

const isQuiet = (p) => p.hour >= cfg.quiet.fromHour && p.hour < cfg.quiet.toHour;
const slotLabel = (hour) => `${((hour + 11) % 12) + 1}:00 ${hour < 12 ? 'ص' : 'م'}`;

const pendingCount = () => Number(db.get(
  `SELECT COUNT(*) AS n FROM messages m JOIN watched_groups w ON w.jid = m.group_jid WHERE m.summarized = 0 AND m.deleted = 0`).n);

// قابلة للاستبدال في الاختبارات
const deps = {
  run: (opts) => require('./summarizer').run(opts),
  canSend: () => sessions.get('bot')?.status === 'open',
  notify: (text) => output.toOwner(text),
};

let busy = false;

async function tick(now = new Date()) {
  if (busy || !deps.canSend()) return;
  busy = true;
  try {
    const p = cairoParts(now);
    const st = state.get('sched', {});
    const save = () => state.set('sched', st);
    const t = now.getTime();

    // 1) إعادة محاولة ملخص فشل
    if (st.retry && t >= st.retry.at) {
      const res = await deps.run({ kind: 'retry', label: st.retry.label });
      if (res.status === 'ok' || res.status === 'empty') { st.retry = null; save(); }
      else {
        const next = st.retry.attempt + 1;
        if (next >= cfg.retryMinutes.length) {
          st.retry = null; save();
          await deps.notify('⚠️ فشل التلخيص كذا مرة (الـ AI مش متاح). الرسايل محفوظة وهتتلخص في الملخص الجاي.').catch(() => {});
        } else { st.retry = { ...st.retry, attempt: next, at: t + cfg.retryMinutes[next] * 60000 }; save(); }
      }
    }

    // 2) الملخصات المجدولة (بتعوّض اللي فات بعد restart: ملخص واحد بس يغطي كل الرسايل)
    const cur = latestSlot(p);
    if (!st.lastSlot) { st.lastSlot = cur.key; save(); }
    else if (cur.key > st.lastSlot) {
      const skip = st.skipSlot === cur.key;
      if (st.skipSlot && st.skipSlot <= cur.key) st.skipSlot = null;
      if (skip) {
        log.info(`تخطي ملخص ${slotLabel(cur.hour)} (اتعمل ملخص قبله بسبب عدد الرسايل)`);
        st.lastSlot = cur.key; save();
      } else {
        const res = await deps.run({ kind: 'scheduled', label: slotLabel(cur.hour), late: cur.minutesLate > cfg.lateAfterMin });
        if (res.status === 'busy') return;
        st.lastSlot = cur.key;
        if (res.status === 'failed' && !st.retry) {
          st.retry = { at: t + cfg.retryMinutes[0] * 60000, attempt: 0, label: slotLabel(cur.hour) };
          await deps.notify(`⚠️ مقدرتش أعمل ملخص ${slotLabel(cur.hour)}${res.error ? ` (${String(res.error).slice(0, 120)})` : ''}. هحاول تاني بعد ${cfg.retryMinutes[0]} دقايق.`).catch(() => {});
        }
        save();
      }
    }

    // 3) ملخص لما تتجمع 100 رسالة (مش في فترة الهدوء)
    if (!isQuiet(p) && !st.retry && t - (st.lastCountAt || 0) >= cfg.countCooldownMin * 60000) {
      const n = pendingCount();
      if (n >= cfg.countThreshold) {
        const res = await deps.run({ kind: 'count', count: n });
        if (res.status === 'busy') return;
        st.lastCountAt = t;
        if (res.status === 'ok') st.skipSlot = nextSlot(p).key; // أقرب ميعاد مجدول بيتخطى
        save();
      }
    }
  } catch (e) {
    log.error('scheduler', e);
  } finally {
    busy = false;
  }
}

function describe(now = new Date()) {
  const p = cairoParts(now);
  const st = state.get('sched', {});
  const nx = nextSlot(p);
  return { next: slotLabel(nx.hour), skipped: st.skipSlot === nx.key, quiet: isQuiet(p), retry: !!st.retry };
}

function start() {
  setInterval(() => tick().catch((e) => log.error('tick', e)), 20000).unref();
  log.info(`المجدول شغال (مواعيد: ${hoursSorted().map(slotLabel).join('، ')})`);
}

module.exports = { start, tick, describe, deps, cairoParts, latestSlot, nextSlot, isQuiet, slotLabel };
