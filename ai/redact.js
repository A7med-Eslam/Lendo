'use strict';
// إخفاء البيانات الحساسة قبل ما أي نص يطلع لخدمة AI خارجية
const PATTERNS = [
  // معرّفات واتساب
  [/\b\d{6,}(?::\d+)?@(?:s\.whatsapp\.net|lid|g\.us)\b/g, '[معرّف]'],
  // إيميلات
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[إيميل]'],
  // باسوردات وتوكنز في الروابط (zoom pwd=...)
  [/\b(pwd|password|passcode|token|secret|key)=([^&\s]+)/gi, (m, k) => `${k}=***`],
  // أرقام موبايل مصرية (010/011/012/015) بأي شكل
  [/(?<!\d)(?:\+?20[\s-]?|0)1[0125](?:[\s-]?\d){8}(?!\d)/g, '[رقم]'],
  // أرقام دولية بعلامة +
  [/\+\d(?:[\s-]?\d){8,14}(?!\d)/g, '[رقم]'],
];

function redact(text) {
  let out = String(text ?? '');
  let count = 0;
  for (const [re, sub] of PATTERNS) {
    out = out.replace(re, (...a) => {
      count++;
      return typeof sub === 'function' ? sub(...a) : sub;
    });
  }
  return { text: out, count };
}

module.exports = { redact };
