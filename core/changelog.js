'use strict';
const fs = require('fs');
const path = require('path');
const { ROOT } = require('../config/settings');
const { date12 } = require('./time');

function readAll() {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'CHANGELOG.json'), 'utf8')); } catch { return {}; }
}

function cmp(a, b) {
  const pa = String(a).split('.').map(Number); const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d; }
  return 0;
}

// ملخص التحديث اللي بيتبعت على Testing بعد إعادة التشغيل
function format(from, to) {
  const log = readAll();
  let versions = [to];
  if (from && cmp(from, to) < 0) {
    const between = Object.keys(log).filter((v) => cmp(v, from) > 0 && cmp(v, to) <= 0).sort(cmp).reverse().slice(0, 5);
    if (between.length) versions = between;
  }
  const head = from && from !== to
    ? `🚀 *تم تحديث ليندو بنجاح من v${from} إلى v${to}!*`
    : `🚀 *تم تشغيل ليندو v${to}*`;
  const lines = [head, `🕒 ${date12()}`, ''];
  let any = false;
  for (const v of versions) {
    const entry = log[v];
    if (!entry?.changes?.length) continue;
    any = true;
    lines.push(versions.length > 1 ? `*أبرز تحديثات v${v}:*` : '*أبرز التحديثات:*');
    for (const c of entry.changes) lines.push(`• ${c}`);
    lines.push('');
  }
  if (!any) lines.push('_مفيش ملاحظات مسجلة للإصدار ده._');
  return lines.join('\n').trim();
}

module.exports = { format, entry: (v) => readAll()[v] || null, cmp };
