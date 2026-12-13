'use strict';
// محلل سريع بالكود لأشهر طلبات التذكير ("فكرني الساعة 9:30 ...")، من غير ما نعتمد على الـ AI في الحاجات الواضحة.
// بيرجّع null لو مش متأكد، وساعتها الطلب بيروح للـ AI.
const T = require('./timeparse');

const strip = (s) => String(s).replace(/[\u064B-\u065F\u0670\u0640]/g, '');
// تطبيع حرف بحرف (نفس الطول) عشان نقدر نقصّ المحتوى من النص الأصلي
const fold = (s) => s.replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase();

const AM = ['ص', 'صباحا', 'صبح', 'الصبح', 'الصباح', 'الفجر', 'am'];
const PM = ['م', 'مساء', 'مساءا', 'بالليل', 'الليل', 'ليلا', 'العصر', 'عصرا', 'المغرب', 'العشا', 'الضهر', 'الظهر', 'ظهرا', 'pm'];
const PERIOD = `(?:${[...AM, ...PM].sort((a, b) => b.length - a.length).join('|')})`;
const periodOf = (w) => (AM.includes(w) ? 'am' : PM.includes(w) ? 'pm' : null);
const LBL = '(?![\\p{L}])';

const WEEKDAYS = [
  ['السبت', 'sat'], ['الاحد', 'sun'], ['الاثنين', 'mon'], ['الاتنين', 'mon'], ['الثلاثاء', 'tue'], ['التلات', 'tue'], ['الثلاثا', 'tue'],
  ['الاربعاء', 'wed'], ['الاربع', 'wed'], ['الاربعا', 'wed'], ['الخميس', 'thu'], ['الجمعه', 'fri'],
];

function fraction(word) { return { نص: 30, نصف: 30, ربع: 15, ثلث: 20 }[word] ?? null; }

// يطلّع الوقت من النص ويرجّع {time, start, end} أو null (أو 'many' لو أكتر من وقت)
function findTime(f, { loose = false } = {}) {
  const found = [];
  const push = (m, hour, minute, p) => found.push({ start: m.index, end: m.index + m[0].length, hour: Number(hour), minute, period: p ? periodOf(p) : null });

  // 1) الساعة 9 / الساعة 9:30 / الساعة 9 ونص / الساعة 8 الا ربع
  const re1 = new RegExp(`(?:الساعه|ساعه|س)\\s*(\\d{1,2})(?:[:.](\\d{2}))?(?:\\s*و\\s*(نص|نصف|ربع|ثلث)|\\s*الا\\s*(ربع|ثلث))?(?:\\s*(${PERIOD})${LBL})?`, 'gu');
  for (const m of f.matchAll(re1)) {
    let hour = Number(m[1]); let minute = m[2] ? Number(m[2]) : 0;
    if (m[3]) minute = fraction(m[3]);
    if (m[4]) { minute = 60 - fraction(m[4]); hour = hour === 1 ? 12 : hour - 1; }
    push(m, hour, minute, m[5]);
  }
  // 2) 9:30 (وقت بنقطتين) من غير كلمة "الساعة"
  const re2 = new RegExp(`(?<![\\d:])(\\d{1,2}):(\\d{2})(?:\\s*(${PERIOD})${LBL})?`, 'gu');
  for (const m of f.matchAll(re2)) if (!found.some((x) => m.index >= x.start && m.index < x.end)) push(m, m[1], Number(m[2]), m[3]);
  // 3) 9 الصبح / 4 م (رقم + كلمة فترة)
  const re3 = new RegExp(`(?<![\\d:/.])(\\d{1,2})\\s*(${PERIOD})${LBL}`, 'gu');
  for (const m of f.matchAll(re3)) if (!found.some((x) => m.index >= x.start && m.index < x.end)) push(m, m[1], 0, m[2]);
  // 4) (للردود القصيرة بس) رقم لوحده
  if (loose && !found.length) {
    const m = f.match(/^\s*(\d{1,2})\s*$/);
    if (m) found.push({ start: m.index, end: m[0].length, hour: Number(m[1]), minute: 0, period: null });
  }

  if (!found.length) return null;
  if (found.length > 1) return 'many';
  const x = found[0];
  if (!(x.hour >= 0 && x.hour <= 24) || !(x.minute >= 0 && x.minute <= 59)) return 'many';
  const period = x.hour > 12 || x.hour === 0 ? '24h' : x.period;
  return { time: { hour: x.hour === 24 ? 0 : x.hour, minute: x.minute, period }, start: x.start, end: x.end };
}

function findRelative(f) {
  const re = new RegExp('بعد\\s+(?:(\\d+)|(نصف|نص|ربع|ساعتين|ساعه|دقيقتين|دقيقه|يومين|يوم|اسبوعين|اسبوع))\\s*(ساعه|ساعات|ساعة|دقيقه|دقايق|دقيقه|يوم|ايام|اسبوع|اسابيع)?(?:\\s*و\\s*(نص|نصف|ربع))?', 'u');
  const m = f.match(re);
  if (!m) return null;
  const rel = {};
  const add = (k, v) => { rel[k] = (rel[k] || 0) + v; };
  const unit = (u) => (/^ساع/.test(u) ? 'hours' : /^دقي|^دقا/.test(u) ? 'minutes' : /^يوم|^ايام/.test(u) ? 'days' : /^اسب|^اسا/.test(u) ? 'weeks' : null);
  if (m[1]) {
    const k = unit(m[3] || '');
    if (!k) return null;
    add(k, Number(m[1]));
  } else {
    const w = m[2];
    if (w === 'ساعه') add('hours', 1);
    else if (w === 'ساعتين') add('hours', 2);
    else if (w === 'دقيقه') add('minutes', 1);
    else if (w === 'دقيقتين') add('minutes', 2);
    else if (w === 'يوم') add('days', 1);
    else if (w === 'يومين') add('days', 2);
    else if (w === 'اسبوع') add('weeks', 1);
    else if (w === 'اسبوعين') add('weeks', 2);
    else if (fraction(w) && m[3] && /^ساع/.test(m[3])) add('minutes', fraction(w));
    else return null;
  }
  if (m[4] && fraction(m[4]) && (rel.hours || rel.minutes)) add('minutes', fraction(m[4]));
  return { relative: rel, start: m.index, end: m.index + m[0].length };
}

function findDate(f) {
  let m = f.match(/بعد\s+(?:بكره|بكرا|بكرة)/u);
  if (m) return { date: { kind: 'after_tomorrow' }, start: m.index, end: m.index + m[0].length };
  m = f.match(new RegExp(`(?:^|\\s)(بكره|بكرا|غدا)${LBL}`, 'u'));
  if (m) return { date: { kind: 'tomorrow' }, start: m.index + m[0].indexOf(m[1]), end: m.index + m[0].length };
  m = f.match(new RegExp(`(?:^|\\s)(النهارده|النهاردا|انهارده|اليوم)${LBL}`, 'u'));
  if (m) return { date: { kind: 'today' }, start: m.index + m[0].indexOf(m[1]), end: m.index + m[0].length };
  for (const [name, wd] of WEEKDAYS) {
    m = f.match(new RegExp(`(?:يوم\\s+)?${name}${LBL}(?:\\s+(?:الجايه|الجاي|القادمه|القادم)${LBL})?`, 'u'));
    if (m) return { date: { kind: 'weekday', weekday: wd }, start: m.index, end: m.index + m[0].length };
  }
  m = f.match(/(?:يوم\s+)?(?<![\d:])(\d{1,2})\s*[/\-]\s*(\d{1,2})(?:\s*[/\-]\s*(\d{2,4}))?(?![\d:])/);
  if (m && Number(m[1]) <= 31 && Number(m[2]) <= 12) {
    const y = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : undefined;
    return { date: { kind: 'absolute', day: Number(m[1]), month: Number(m[2]), ...(y ? { year: y } : {}) }, start: m.index, end: m.index + m[0].length };
  }
  m = f.match(/يوم\s+(\d{1,2})(?![\d:/])/);
  if (m && Number(m[1]) <= 31) return { date: { kind: 'absolute', day: Number(m[1]) }, start: m.index, end: m.index + m[0].length };
  return null;
}

const cut = (s, ranges) => {
  let out = '';
  let pos = 0;
  for (const [a, b] of [...ranges].sort((x, y) => x[0] - y[0])) { out += s.slice(pos, a); pos = Math.max(pos, b); }
  return out + s.slice(pos);
};

const TRIGGER = /(?:عايزك\s+|عاوزك\s+|عايز\s+|عاوز\s+|ممكن\s+|لو\s+سمحت\s+|يا\s+ليندو\s+|ليندو\s+)*(?:ت)?(?:فكرني|فكرنا|فكرنى|ذكرني|نبهني|فكريني)(?![\p{L}])/u;

// "فكرني ..." => { intent, text, when } أو null
function reminder(rawText) {
  const raw = strip(T.normDigits(rawText)).replace(/\s+/g, ' ').trim();
  const f = fold(raw);
  const tr = f.match(TRIGGER);
  if (!tr) return null;

  const rel = findRelative(f);
  const date = findDate(f);
  const tm = findTime(f);
  if (tm === 'many') return null;
  if (!rel && !tm && !date) return null;
  if (rel && (tm || date)) { // "بعد يومين الساعة 9" مسموح، غير كده نسيبه للـ AI
    if (!(rel.relative.days && !rel.relative.hours && !rel.relative.minutes && tm && !date)) return null;
  }

  const ranges = [[tr.index, tr.index + tr[0].length]];
  const when = {};
  if (rel) { when.relative = rel.relative; ranges.push([rel.start, rel.end]); }
  if (date) { when.date = date.date; ranges.push([date.start, date.end]); }
  if (tm) { when.time = tm.time; ranges.push([tm.start, tm.end]); }

  let text = cut(raw, ranges).replace(/\s+/g, ' ').trim();
  text = text.replace(/^(?:ان|اني|إني|أني|أن|عشان|علشان|اللي)\s+/u, '').replace(/^[\s,،:؛-]+|[\s,،:؛?؟!.-]+$/gu, '').trim();
  if (/^(?:و|او|أو)\s*\d/u.test(text)) return null; // "الساعة 9 و 10": مش واضح، نسيبه للـ AI
  return { intent: 'reminder_create', text, when };
}

// رد قصير على سؤال معلّق: "م" / "9:30 م" / "بكرة" / "الساعة 9" / "9"
function fragment(rawText) {
  const raw = strip(T.normDigits(rawText)).replace(/\s+/g, ' ').trim();
  if (!raw || raw.length > 40) return null;
  const f = fold(raw);
  const only = f.replace(/[.!؟?،,]/g, '').trim();
  if (AM.includes(only) || PM.includes(only)) return { periodOnly: periodOf(only) };
  const rel = findRelative(f);
  const date = findDate(f);
  const tm = findTime(f, { loose: true });
  if (tm === 'many') return null;
  if (!rel && !date && !tm) return null;
  const when = {};
  if (rel) when.relative = rel.relative;
  if (date) when.date = date.date;
  if (tm) when.time = tm.time;
  return { when };
}

// يدمج الرد القصير مع الطلب المعلّق
function merge(pendingWhen, frag) {
  const base = pendingWhen || {};
  if (frag.periodOnly) {
    if (!base.time || base.time.period === '24h') return null;
    return { ...base, time: { ...base.time, period: frag.periodOnly } };
  }
  const out = { ...base, ...frag.when };
  if (frag.when.relative) { delete out.date; delete out.time; }
  return out;
}

module.exports = { reminder, fragment, merge };
