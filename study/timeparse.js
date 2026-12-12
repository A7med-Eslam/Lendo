'use strict';
// حساب التواريخ والأوقات بالكود (مش بالـ AI): الـ AI بيطلّع نية منظمة بس (بكرة، الاتنين، الساعة 4)، وهنا بنحوّلها لوقت فعلي بتوقيت القاهرة.
const { TZ } = require('../config/settings');

const WD = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const WD_AR = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];

const pad = (n) => String(n).padStart(2, '0');

function normDigits(s) {
  return String(s ?? '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

// ts (ثواني) -> أجزاء توقيت القاهرة
function parts(ts) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', weekday: 'short', hourCycle: 'h23' }).formatToParts(new Date(ts * 1000));
  const g = (t) => p.find((x) => x.type === t).value;
  const wd = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[g('weekday')];
  return { y: Number(g('year')), m: Number(g('month')), d: Number(g('day')), h: Number(g('hour')) % 24, min: Number(g('minute')), wd };
}

// وقت محلي في القاهرة -> ts (بيراعي التوقيت الصيفي)
function toTs(y, m, d, h = 0, min = 0) {
  const naive = Date.UTC(y, m - 1, d, h, min);
  let ts = naive / 1000;
  for (let i = 0; i < 3; i++) {
    const p = parts(ts);
    const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min) / 1000;
    const diff = asUtc - ts; // فرق التوقيت الحالي
    ts = naive / 1000 - diff;
  }
  return ts;
}

function addDays(y, m, d, n) {
  const x = new Date(Date.UTC(y, m - 1, d + n));
  return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate() };
}
const wdOf = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();
const dateKey = (p) => `${p.y}-${pad(p.m)}-${pad(p.d)}`;

function fmtTime(h, min) {
  return `${((h + 11) % 12) + 1}:${pad(min)} ${h < 12 ? 'ص' : 'م'}`;
}

// وصف مقروء: "النهاردة 4:00 م" / "بكرة 9:00 ص" / "الاتنين 15/12 4:00 م"
function describe(ts, nowTs = Math.floor(Date.now() / 1000), allDay = false) {
  const t = parts(ts); const n = parts(nowTs);
  const diffDays = Math.round((Date.UTC(t.y, t.m - 1, t.d) - Date.UTC(n.y, n.m - 1, n.d)) / 86400000);
  let day;
  if (diffDays === 0) day = 'النهاردة';
  else if (diffDays === 1) day = 'بكرة';
  else if (diffDays === 2) day = 'بعد بكرة';
  else day = `${WD_AR[t.wd]} ${pad(t.d)}/${pad(t.m)}${t.y !== n.y ? `/${t.y}` : ''}`;
  return allDay ? `${day} (طول اليوم)` : `${day} ${fmtTime(t.h, t.min)}`;
}

function relativeAr(seconds) {
  const m = Math.round(seconds / 60);
  if (m < 1) return 'دلوقتي';
  if (m < 60) return m === 1 ? 'بعد دقيقة' : m === 2 ? 'بعد دقيقتين' : m <= 10 ? `بعد ${m} دقايق` : `بعد ${m} دقيقة`;
  const h = Math.floor(m / 60); const r = m % 60;
  const hs = h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : h <= 10 ? `${h} ساعات` : `${h} ساعة`;
  if (h >= 24) { const d = Math.floor(h / 24); return d === 1 ? 'بعد يوم' : d === 2 ? 'بعد يومين' : `بعد ${d} أيام`; }
  return r ? `بعد ${hs} و${r} دقيقة` : `بعد ${hs}`;
}

// الفترة اللي بنفترضها لو مفيش ص/م (للأحداث): 7-11 صباحًا، 12 ضهرًا، 1-6 بعد الضهر
const guessPeriod = (h12) => (h12 >= 7 && h12 <= 11 ? 'am' : 'pm');

function to24(hour, period) {
  if (period === 'am') return hour === 12 ? 0 : hour;
  return hour === 12 ? 12 : hour + 12;
}

/**
 * when = { relative?:{minutes,hours,days,weeks}, date?:{kind,weekday,day,month,year,offset}, time?:{hour,minute,period} }
 * opts = { ref: ts بالثواني (وقت الرسالة), mode: 'reminder' | 'event' }
 * بيرجّع { ts, allDay, ambiguous, assumed } أو { error }
 */
function resolveWhen(when, { ref, mode = 'event' } = {}) {
  if (!when || typeof when !== 'object') return { error: 'no_when' };
  const now = parts(ref);
  const rel = when.relative;
  const time = when.time;
  const date = when.date;

  // 1) نسبي: "بعد ساعتين"
  if (rel && !date) {
    const mins = Number(rel.minutes || 0) + Number(rel.hours || 0) * 60;
    const days = Number(rel.days || 0) + Number(rel.weeks || 0) * 7;
    if (![mins, days].every(Number.isFinite) || (mins <= 0 && days <= 0)) return { error: 'bad_relative' };
    if (days > 0 && !(mins > 0)) {
      const t = addDays(now.y, now.m, now.d, days);
      if (time && time.hour !== undefined && time.hour !== null) return finish(resolveClock(t, time, { ref, mode, explicitDate: true }), ref);
      return finish({ ts: toTs(t.y, t.m, t.d, now.h, now.min), allDay: false, ambiguous: false }, ref);
    }
    return finish({ ts: ref + mins * 60 + (days > 0 ? days * 86400 : 0), allDay: false, ambiguous: false }, ref);
  }

  // 2) تاريخ (+ وقت اختياري)
  let day = { y: now.y, m: now.m, d: now.d };
  let explicitDate = false;
  if (date) {
    explicitDate = true;
    switch (date.kind) {
      case 'today': explicitDate = false; break;
      case 'tomorrow': day = addDays(now.y, now.m, now.d, 1); break;
      case 'after_tomorrow': day = addDays(now.y, now.m, now.d, 2); break;
      case 'offset_days': { const n = Number(date.offset); if (!Number.isInteger(n) || n < 0 || n > 730) return { error: 'bad_date' }; day = addDays(now.y, now.m, now.d, n); break; }
      case 'weekday': {
        const wd = typeof date.weekday === 'string' ? WD[date.weekday.toLowerCase().slice(0, 3)] : Number(date.weekday);
        if (!(wd >= 0 && wd <= 6)) return { error: 'bad_weekday' };
        const ahead = ((wd - now.wd + 7) % 7) || 7; // نفس اليوم = الأسبوع الجاي
        day = addDays(now.y, now.m, now.d, ahead);
        break;
      }
      case 'absolute': {
        const d = Number(date.day); let m = Number(date.month); let y = Number(date.year);
        if (!(d >= 1 && d <= 31)) return { error: 'bad_date' };
        const noMonth = !(m >= 1 && m <= 12);
        if (noMonth) m = d >= now.d ? now.m : (now.m % 12) + 1;
        if (!(y >= 2000)) {
          y = now.y;
          if (noMonth && m < now.m) y += 1;
          else if (!noMonth && (m < now.m || (m === now.m && d < now.d))) y += 1;
        }
        const chk = new Date(Date.UTC(y, m - 1, d));
        if (chk.getUTCMonth() !== m - 1 || chk.getUTCDate() !== d) return { error: 'bad_date' };
        day = { y, m, d };
        break;
      }
      default: return { error: 'bad_date' };
    }
  }

  const hasTime = time && time.hour !== undefined && time.hour !== null && time.hour !== '';
  if (!hasTime) {
    if (mode === 'reminder') return { error: 'time_missing' };
    if (!explicitDate) return { error: 'no_when' };
    return finish({ ts: toTs(day.y, day.m, day.d, 0, 0), allDay: true, ambiguous: false }, ref, true);
  }
  let r = resolveClock(day, time, { ref, mode, explicitDate });
  // وقت من غير تاريخ ("الساعة 4م") وعدّى النهاردة => بكرة
  if (!date && !r.error && r.ts <= ref) {
    const t = addDays(day.y, day.m, day.d, 1);
    r = resolveClock(t, time, { ref, mode, explicitDate: true });
  }
  return finish(r, ref);
}

function resolveClock(day, time, { ref, mode, explicitDate }) {
  const hour = Number(time.hour); const minute = Number(time.minute || 0);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) return { error: 'bad_time' };
  const period = time.period === 'am' || time.period === 'pm' ? time.period : null;

  // وقت 24 ساعة صريح (13..23 أو 0) أو period=24h
  if (time.period === '24h' || hour > 12 || hour === 0) {
    return { ts: toTs(day.y, day.m, day.d, hour, minute), allDay: false, ambiguous: false };
  }
  if (period) return { ts: toTs(day.y, day.m, day.d, to24(hour, period), minute), allDay: false, ambiguous: false };

  // من غير ص/م
  const amH = to24(hour, 'am'); const pmH = to24(hour, 'pm');
  if (!explicitDate) {
    // النهاردة: أقرب ميعاد جاي (لو بتكلمه الساعة 2 ونقول 4 يبقى 4م)
    const cands = [toTs(day.y, day.m, day.d, amH, minute), toTs(day.y, day.m, day.d, pmH, minute)].sort((a, b) => a - b);
    const future = cands.find((c) => c > ref + 30);
    if (future) return { ts: future, allDay: false, ambiguous: mode === 'event' || (parts(future).h < 6), assumed: parts(future).h < 12 ? 'am' : 'pm' };
    const t = addDays(day.y, day.m, day.d, 1);
    const next = toTs(t.y, t.m, t.d, Math.min(amH, pmH), minute);
    return { ts: next, allDay: false, ambiguous: true, assumed: 'am' };
  }
  const g = guessPeriod(hour);
  return { ts: toTs(day.y, day.m, day.d, to24(hour, g), minute), allDay: false, ambiguous: true, assumed: g };
}

function finish(r, ref, allDay = false) {
  if (r.error) return r;
  if (!allDay && r.ts < ref - 60) return { error: 'past', ts: r.ts };
  if (allDay) {
    const p = parts(ref);
    const start = toTs(p.y, p.m, p.d, 0, 0);
    if (r.ts < start) return { error: 'past', ts: r.ts };
  }
  return { ts: r.ts, allDay: !!r.allDay, ambiguous: !!r.ambiguous, assumed: r.assumed };
}

module.exports = { resolveWhen, describe, relativeAr, normDigits, parts, toTs, addDays, fmtTime, dateKey, WD_AR };
