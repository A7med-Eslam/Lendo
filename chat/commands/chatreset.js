'use strict';
const memory = require('../memory');

module.exports = {
  name: 'chatreset',
  aliases: ['تصفير_الدردشة'],
  desc: 'يصفّر ذاكرة الدردشة (آخر 200 رسالة) بتاعة الجروب ده',
  usage: '!chatreset',
  category: 'chat',
  ownerOnly: true,
  groupOnly: true,
  async run(ctx) {
    const n = memory.size(ctx.jid);
    memory.reset(ctx.jid);
    return ctx.reply(`🧹 مسحت ذاكرة الدردشة بتاعة الجروب ده (${n} رسالة).`);
  },
};
