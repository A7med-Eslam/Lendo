'use strict';
const sessions = require('../sessions');
const state = require('../state');
const db = require('../db');
const settings = require('../../config/settings');
const groups = require('../../study/groups');
const scheduler = require('../../study/scheduler');
const alertsMod = require('../../study/alerts');
const gcal = require('../../study/gcal');
const events = require('../../study/events');
const reminders = require('../../study/reminders');
const moderation = require('../../chat/moderation');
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
    const main = sessions.get('main');
    const pending = Number(db.get('SELECT COUNT(*) AS n FROM messages WHERE summarized = 0 AND deleted = 0').n);
    const upd = state.get('update');
    const lines = [
      '📊 *حالة ليندو*',
      `• الإصدار: v${pkg.version}`,
      `• شغال من: ${duration(process.uptime() * 1000)}`,
      `• حساب البوت: ${s ? LABELS[s.status] || s.status : 'غير مشغل'}`,
      `• حسابك الشخصي (قراءة فقط): ${main ? LABELS[main.status] || main.status : settings.enableMain ? 'غير مشغل' : 'غير مفعّل (ENABLE_MAIN=1)'}`,
      `• جروبات متراقبة: ${groups.watchedList().length} | رسايل لسه متلخصتش: ${pending}`,
      ...(settings.enableMain ? (() => { const d = scheduler.describe(); return [`• الملخص الجاي: ${d.next}${d.skipped ? ' (هيتخطى)' : ''}${d.quiet ? ' | فترة هدوء' : ''}${d.retry ? ' | في إعادة محاولة' : ''}`]; })() : []),
      ...(settings.enableMain ? [`• تنبيهات آخر 24 ساعة: ${Object.values(alertsMod.recentCounts()).reduce((a, b) => a + b, 0)}`] : []),
      `• الكالندر: ${gcal.configured() ? 'متظبط ✅' : 'مش متظبط ⚪ (!gcal)'} | مواعيد جاية: ${events.listUpcoming().length} | تذكيرات: ${reminders.listPending(50).length}`,
      `• الإدارة: محظور ${moderation.listBans().length} | دردشة شغالة في ${Number(db.get('SELECT COUNT(*) AS n FROM chat_groups WHERE enabled = 1').n)} جروب | تايم أوت/منع شغال ${Number(db.get("SELECT COUNT(*) AS n FROM member_actions WHERE action IN ('timeout','mute_type') AND (until_ts IS NULL OR until_ts > strftime('%s','now'))").n)}`,
      `• جروب اللوج: ${state.get('logGroup') ? 'متحدد ✅' : 'غير محدد ❌ (استخدم !setlog)'}`,
      `• آخر تحديث: ${upd ? `v${upd.to} (${upd.status === 'verifying' ? 'قيد التحقق ⏳' : 'تم التحقق ✅'})` : 'مفيش'}`,
      `• الذاكرة: ${Math.round(process.memoryUsage().rss / 1048576)} MB`,
      `• Node: ${process.version}`,
      `• الوقت الآن: ${time12()}`,
    ];
    await ctx.reply(lines.join('\n'));
  },
};
