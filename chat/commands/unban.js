'use strict';
const fingerprint = require('../fingerprint');
const moderation = require('../moderation');
const targets = require('../targets');

module.exports = {
  name: 'unban',
  aliases: ['فك_حظر'],
  desc: 'يفك الحظر: reply على الرسالة، أو !unban <رقم من !banlist> (بيشتغل في الجروبات والخاص)',
  usage: '!unban [رقم] (أو reply)',
  category: 'chat',
  ownerOnly: true,
  async run(ctx) {
    const n = Number(ctx.args[0]);
    if (Number.isInteger(n) && n > 0) {
      return ctx.reply(moderation.removeBanById(n) ? `✅ اتفك الحظر عن #${n}` : `⚠️ مفيش عنصر محظور برقم ${n} (شوف !banlist)`);
    }
    const ci = ctx.isGroup ? targets.contextInfoOf(ctx.msg.message) : null;
    if (!ci?.quotedMessage) return ctx.reply('ℹ️ اعمل reply على الرسالة أو اكتب !unban <رقم> (الرقم من !banlist)');
    const removed = moderation.removeBansByHash(fingerprint.analyze(ci.quotedMessage).fps);
    return ctx.reply(removed ? `✅ اتفك الحظر (${removed})` : 'ℹ️ المحتوى ده مكانش محظور.');
  },
};
