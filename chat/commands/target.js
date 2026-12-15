'use strict';
const cfg = require('../../config/chat');
const ident = require('../identity');
const moderation = require('../moderation');
const targets = require('../targets');
const { parseDuration, parseEmoji, fmtDuration } = require('../util');

module.exports = {
  name: 'target',
  aliases: ['traget', 'استهداف'],
  desc: '!target @شخص = تايم أوت 5 دقايق | !target @شخص 10m = لمدة | !target @شخص 😂 = ريأكت تلقائي بلا مدة (من غير رسالة). (أو reply على رسالته)',
  usage: '!target @شخص [مدة | إيموجي]',
  category: 'chat',
  ownerOnly: true,
  groupOnly: true,
  async run(ctx) {
    const list = await targets.resolve(ctx.sock, ctx.msg);
    if (!list.length) return ctx.reply('ℹ️ اعمل منشن للشخص أو reply على رسالته: !target @شخص [مدة|إيموجي]');
    const arg = ctx.args.find((a) => !a.startsWith('@'));
    const emoji = arg ? parseEmoji(arg) : null;
    let seconds = cfg.defaultActionMinutes * 60;
    if (arg && !emoji) {
      seconds = parseDuration(arg);
      if (!seconds) return ctx.reply(`⚠️ مدة مش مفهومة: "${arg}". جرّب 10m أو 2h أو 30 دقيقة (من 30 ثانية لحد 7 أيام).`);
    }
    const done = [];
    for (const t of list) {
      if (t.owner) { done.push(`⚠️ ${t.label}: مينفعش أعمل ده على المالك`); continue; }
      if (emoji) {
        moderation.addAction({ groupJid: ctx.jid, ids: t.ids, mentionJid: t.mentionJid, action: 'target_emoji', arg: emoji });
        done.push(`🎯 ${t.label}: ريأكت ${emoji} على كل رسايله (!untarget للإلغاء)`);
      } else {
        moderation.addAction({ groupJid: ctx.jid, ids: t.ids, mentionJid: t.mentionJid, action: 'timeout', seconds, reason: 'owner' });
        moderation.say(ctx.jid, `⏳ يا ${ident.mentionText(t.mentionJid)} واخد تايم أوت ل ${fmtDuration(seconds)}.`, [t.mentionJid]);
        done.push(`⏳ ${t.label}: تايم أوت ${fmtDuration(seconds)}`);
      }
    }
    return ctx.reply(done.join('\n'));
  },
};
