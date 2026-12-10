'use strict';
const { TZ } = require('../config/settings');

// 12 ساعة بتوقيت القاهرة: "2:06 م"
function time12(date = new Date()) {
  const s = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric', minute: '2-digit', hour12: true, timeZone: TZ,
  }).format(date);
  return s.replace(/\s*AM/i, ' ص').replace(/\s*PM/i, ' م');
}

function date12(date = new Date()) {
  const d = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit', month: '2-digit', year: 'numeric', timeZone: TZ,
  }).format(date);
  return `${d} - ${time12(date)}`;
}

// عدّاد عربي: 1 يوم / يومين / 3-10 أيام / 11+ يوم
function plural(n, one, two, few, many) {
  if (n === 1) return `${one}`;
  if (n === 2) return `${two}`;
  return n >= 3 && n <= 10 ? `${n} ${few}` : `${n} ${many}`;
}

function duration(ms) {
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const parts = [];
  if (d) parts.push(plural(d, 'يوم', 'يومين', 'أيام', 'يوم'));
  if (h) parts.push(plural(h, 'ساعة', 'ساعتين', 'ساعات', 'ساعة'));
  if (m || !parts.length) parts.push(m ? plural(m, 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة') : 'أقل من دقيقة');
  return parts.join(' و ');
}

module.exports = { time12, date12, duration };
