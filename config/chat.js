'use strict';
// إعدادات جزء الدردشة والإدارة (حساب البوت في الجروبات)
module.exports = {
  // مدة افتراضية لأوامر الأشخاص (تايم أوت/منع نوع) لو مفيش وقت محدد
  defaultActionMinutes: 5,
  maxActionMinutes: 7 * 24 * 60,

  // anti-spam: 10 رسايل من نفس النوع في 30 ثانية => تايم أوت. أول مرة في اليوم دقيقة، وبعد كده 5 دقايق، وبيتصفّر يوميًا
  spam: { count: 10, windowSec: 30, timeoutMinutes: [1, 5] },

  // ذاكرة الدردشة لكل جروب (ملف): آخر 200 رسالة، والـ AI بياخد آخر 30 بس
  memory: { keep: 200, contextMessages: 30, maxChars: 400 },

  reply: {
    names: ['ليندو', 'لندو', 'lendo'],
    maxAgeSec: 90, // مبنردش على رسايل أقدم من كده (بعد restart مثلًا)
    minGapMs: 3000, // أقل فاصل بين ردين في نفس الجروب
    maxPerMinute: 8,
    typingBaseMs: 700, typingPerChar: 35, typingMaxMs: 4500,
    maxChars: 400,
  },
};
