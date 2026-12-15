'use strict';
const output = require('../../core/output');
const fingerprint = require('../fingerprint');
const moderation = require('../moderation');
const targets = require('../targets');

module.exports = {
  name: 'ban',
  aliases: ['حظر'],
  desc: 'reply على رسالة (نص/ستيكر/صورة/فيديو/فويس/ملف/رابط): يحظر المحتوى ده ويمسحه من أي حد بعد كده',
  usage: '!ban (reply)',
  category: 'chat',
  ownerOnly: true,
  groupOnly: true,
  async run(ctx) {
    const ci = targets.contextInfoOf(ctx.msg.message);
    if (!ci?.quotedMessage) return ctx.reply('ℹ️ اعمل reply على الرسالة اللي عايز تحظرها واكتب !ban');
    const a = fingerprint.analyze(ci.quotedMessage);
    if (!a.primary.length) return ctx.reply('⚠️ مقدرتش أعمل بصمة للرسالة دي (نوع مش مدعوم أو فاضية).');
    const added = moderation.addBans(a.primary);
    if (ci.stanzaId) output.deleteFast({ remoteJid: ctx.jid, id: ci.stanzaId, participant: ci.participant, fromMe: false }).catch(() => {});
    const list = a.primary.map((f) => `${f.kind}: ${f.preview}`).join('\n');
    return ctx.reply(`🚫 *${added ? 'اتحظر' : 'كان محظور بالفعل'}*\n${list}\nهيتمسح تلقائيًا من أي حد في أي جروب.`);
  },
};
