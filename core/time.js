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

function duration(ms) {
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const parts = [];
  if (d) parts.push(`${d} يوم`);
  if (h) parts.push(`${h} ساعة`);
  parts.push(`${m} دقيقة`);
  return parts.join(' و ');
}

module.exports = { time12, date12, duration };
