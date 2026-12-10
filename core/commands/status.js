'use strict';
const sessions = require('../sessions');
const state = require('../state');
const pkg = require('../../package.json');
const { time12, duration } = require('../time');

const LABELS = {
  open: 'متصل ✅',
  connecting: 'بيتصل... ⏳',
  closed: 'فاصل، بيحاول يرجع 🔄',
  logged_out: 'الجلسة اتسجل خروجها ❌ (محتاج ربط جديد)',
};

module.exports = {
  name: 'status',
  aliases: ['حالة'],
  desc: 'حالة البوت: الإصدار والاتصال والذاكرة',
  usage: '!status',
  category: 'system',
  ownerOnly: true,
  async run(ctx) {
    const s = sessions.get('bot');
    const upd = state.get('update');
    const lines = [
      '📊 *حالة ليندو*',
      `• الإصدار: v${pkg.version}`,
      `• شغال من: ${duration(process.uptime() * 1000)}`,
      `• حساب البوت: ${s ? LABELS[s.status] || s.status : 'غير مشغل'}`,
      `• جروب اللوج: ${state.get('logGroup') ? 'متحدد ✅' : 'غير محدد ❌ (استخدم !setlog)'}`,
      `• آخر تحديث: ${upd ? `v${upd.to} (${upd.status === 'verifying' ? 'قيد التحقق ⏳' : 'تم التحقق ✅'})` : 'مفيش'}`,
      `• الذاكرة: ${Math.round(process.memoryUsage().rss / 1048576)} MB`,
      `• Node: ${process.version}`,
      `• الوقت الآن: ${time12()}`,
    ];
    await ctx.reply(lines.join('\n'));
  },
};
