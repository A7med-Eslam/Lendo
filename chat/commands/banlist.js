'use strict';
const moderation = require('../moderation');
const T = require('../../study/timeparse');

module.exports = {
  name: 'banlist',
  aliases: ['المحظور'],
  desc: 'قايمة المحتوى المحظور بأرقامها (للفك بـ !unban <رقم>)',
  usage: '!banlist',
  category: 'chat',
  ownerOnly: true,
  async run(ctx) {
    const rows = moderation.listBans();
    if (!rows.length) return ctx.reply('🚫 مفيش حاجة محظورة.');
    const now = Math.floor(Date.now() / 1000);
    const lines = rows.map((r) => `#${r.id} [${r.kind}] ${r.preview || ''} — ${T.describe(r.created_ts, now)}`);
    let buf = `🚫 *المحظور* (${rows.length})\nللفك: !unban <رقم>\n`;
    for (const l of lines) { if (buf.length + l.length > 3400) { await ctx.reply(buf); buf = ''; } buf += `${buf ? '\n' : ''}${l}`; }
    return ctx.reply(buf);
  },
};
