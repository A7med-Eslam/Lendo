'use strict';
module.exports = {
  name: 'whoami',
  aliases: ['انا'],
  desc: 'يعرض معرّف حسابك (للتشخيص، بيشتغل في الخاص)',
  usage: '!whoami',
  category: 'system',
  dmOnly: true,
  reply: 'here',
  async run(ctx) {
    const s = ctx.sender;
    await ctx.reply([
      '🪪 *معلومات حسابك*',
      `• المعرّف: ${s.jid || '-'}`,
      `• البديل: ${s.alt || '-'}`,
      `• الرقم: ${s.pn || 'غير معروف'}`,
      `• أونر: ${ctx.isOwner ? 'نعم ✅' : 'لا ❌'}`,
      ...(!ctx.isOwner && s.lid ? ['', `لو ده حسابك، ضيف السطر ده في .env وأعد التشغيل:`, `OWNER_LIDS=${s.lid}`] : []),
    ].join('\n'));
  },
};
