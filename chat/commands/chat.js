'use strict';
const keys = require('../../config/keys.chat');
const pipeline = require('../pipeline');
const groupinfo = require('../groupinfo');

module.exports = {
  name: 'chat',
  aliases: ['دردشة'],
  desc: 'تشغيل/إيقاف دردشة ليندو في الجروب ده: !chat (تبديل) | on | off | status',
  usage: '!chat [on|off|status]',
  category: 'chat',
  ownerOnly: true,
  groupOnly: true,
  async run(ctx) {
    const arg = (ctx.args[0] || '').toLowerCase();
    const now = pipeline.isEnabled(ctx.jid);
    let on = now;
    if (['on', 'شغل', '1'].includes(arg)) on = true;
    else if (['off', 'وقف', '0'].includes(arg)) on = false;
    else if (!arg) on = !now;
    if (on !== now) pipeline.setEnabled(ctx.jid, on);
    const subject = (await groupinfo.get(ctx.sock, ctx.jid))?.subject || ctx.jid;
    const hasKeys = keys.groq.length + keys.mistral.length > 0;
    return ctx.reply(`💬 دردشة ليندو في "${subject}": ${on ? 'شغالة ✅' : 'واقفة ⏸️'}${on && !hasKeys ? '\n⚠️ مفيش مفاتيح CHAT_GROQ_API_KEYS / CHAT_MISTRAL_API_KEYS في .env، فمش هيرد.' : ''}`);
  },
};
