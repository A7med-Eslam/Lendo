'use strict';
const db = require('../../core/db');
const summarizer = require('../summarizer');

module.exports = {
  name: 'summary',
  aliases: ['ملخص'],
  desc: 'ملخص فوري للرسايل اللي لسه متلخصتش (بيتبعت في الخاص)',
  usage: '!summary',
  category: 'study',
  ownerOnly: true,
  async run(ctx) {
    if (summarizer.isRunning()) return ctx.reply('⏳ في ملخص شغال دلوقتي، استنى لحد ما يخلص.', 'owner');
    if (!Number(db.get('SELECT COUNT(*) AS n FROM watched_groups').n)) {
      return ctx.reply('ℹ️ مفيش جروبات متراقبة لسه. استخدم !watch list وبعدين !watch add.', 'owner');
    }
    await ctx.reply('⏳ جاري التلخيص... هيوصلك في الخاص.', 'owner');
    const res = await summarizer.run({ kind: 'manual', mark: false });
    if (res.status === 'empty') return ctx.reply('ℹ️ مفيش رسايل جديدة اتجمعت من الجروبات المتراقبة.', 'owner');
    if (res.status === 'busy') return ctx.reply('⏳ في ملخص شغال دلوقتي.', 'owner');
    if (res.status === 'failed') return ctx.reply(`❌ مقدرتش أعمل الملخص${res.error ? `:\n${String(res.error).slice(0, 300)}` : ''}\nالرسايل محفوظة وهتتلخص في الملخص الجاي.`, 'owner');
  },
};
