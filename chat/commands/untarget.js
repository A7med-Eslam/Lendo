'use strict';
const ident = require('../identity');
const moderation = require('../moderation');
const targets = require('../targets');

module.exports = {
  name: 'untarget',
  aliases: ['الغاء_استهداف'],
  desc: 'يلغي التايم أوت أو الريأكت التلقائي عن شخص (منشن أو reply)',
  usage: '!untarget @شخص',
  category: 'chat',
  ownerOnly: true,
  groupOnly: true,
  async run(ctx) {
    const list = await targets.resolve(ctx.sock, ctx.msg);
    if (!list.length) return ctx.reply('ℹ️ اعمل منشن للشخص أو reply على رسالته: !untarget @شخص');
    const done = [];
    for (const t of list) {
      const had = moderation.userActions(ctx.jid, t.ids).some((a) => a.action === 'timeout');
      const n = moderation.clearActions(ctx.jid, t.ids, ['timeout', 'target_emoji']);
      if (had) moderation.say(ctx.jid, `✅ اتلغى التايم أوت عن ${ident.mentionText(t.mentionJid)}.`, [t.mentionJid]);
      done.push(n ? `✅ ${t.label}: اتلغى` : `ℹ️ ${t.label}: مفيش حاجة مفعّلة عليه`);
    }
    return ctx.reply(done.join('\n'));
  },
};
