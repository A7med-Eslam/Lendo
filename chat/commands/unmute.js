'use strict';
const ident = require('../identity');
const moderation = require('../moderation');
const targets = require('../targets');
const { parseMuteType } = require('../util');

module.exports = {
  name: 'unmute',
  aliases: ['فك_منع'],
  desc: 'يفك منع نوع رسايل عن شخص (كل الأنواع، أو نوع معين): !unmute @شخص [نوع]',
  usage: '!unmute @شخص [نوع]',
  category: 'chat',
  ownerOnly: true,
  groupOnly: true,
  async run(ctx) {
    const list = await targets.resolve(ctx.sock, ctx.msg);
    if (!list.length) return ctx.reply('ℹ️ اعمل منشن للشخص أو reply على رسالته: !unmute @شخص [نوع]');
    const type = ctx.args.filter((a) => !a.startsWith('@')).map(parseMuteType).find(Boolean) || null;
    const done = [];
    for (const t of list) {
      const n = moderation.clearActions(ctx.jid, t.ids, ['mute_type'], type);
      if (n) moderation.say(ctx.jid, `✅ اتفك المنع عن ${ident.mentionText(t.mentionJid)}.`, [t.mentionJid]);
      done.push(n ? `✅ ${t.label}: اتفك المنع` : `ℹ️ ${t.label}: مفيش منع مفعّل`);
    }
    return ctx.reply(done.join('\n'));
  },
};
