'use strict';
const cfg = require('../../config/chat');
const ident = require('../identity');
const moderation = require('../moderation');
const targets = require('../targets');
const { parseMuteType, parseDuration, fmtDuration } = require('../util');

const PLURAL = { voice: 'فويسات', sticker: 'ستيكرز', image: 'صور', video: 'فيديوهات', gif: 'جيفات', document: 'ملفات', link: 'روابط', text: 'رسايل' };

module.exports = {
  name: 'mute',
  aliases: ['منع'],
  desc: 'يمنع نوع رسايل من شخص (فويس/ستيكر/صور/فيديو/جيف/ملفات/روابط/نص) 5 دقايق أو المدة اللي تحددها: !mute @شخص فويس 10m',
  usage: '!mute @شخص <نوع> [مدة]',
  category: 'chat',
  ownerOnly: true,
  groupOnly: true,
  async run(ctx) {
    const list = await targets.resolve(ctx.sock, ctx.msg);
    if (!list.length) return ctx.reply('ℹ️ اعمل منشن للشخص أو reply على رسالته: !mute @شخص فويس [مدة]');
    let type = null; let seconds = cfg.defaultActionMinutes * 60; let bad = null;
    for (const a of ctx.args.filter((x) => !x.startsWith('@'))) {
      const t = parseMuteType(a);
      if (t) { type = t; continue; }
      const d = parseDuration(a);
      if (d) seconds = d; else bad = a;
    }
    if (!type) return ctx.reply('⚠️ النوع مش مفهوم. اكتب واحد من: فويس، ستيكر، صور، فيديو، جيف، ملفات، روابط، نص.');
    if (bad) return ctx.reply(`⚠️ مدة مش مفهومة: "${bad}". جرّب 10m أو 2h.`);
    const done = [];
    for (const t of list) {
      if (t.owner) { done.push(`⚠️ ${t.label}: مينفعش أعمل ده على المالك`); continue; }
      moderation.addAction({ groupJid: ctx.jid, ids: t.ids, mentionJid: t.mentionJid, action: 'mute_type', arg: type, seconds, reason: 'owner' });
      moderation.say(ctx.jid, `🔇 يا ${ident.mentionText(t.mentionJid)} ممنوع تبعت ${PLURAL[type]} لمدة ${fmtDuration(seconds)}.`, [t.mentionJid]);
      done.push(`🔇 ${t.label}: ممنوع ${PLURAL[type]} ${fmtDuration(seconds)}`);
    }
    return ctx.reply(done.join('\n'));
  },
};
