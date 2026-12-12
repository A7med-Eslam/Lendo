'use strict';
const state = require('../../core/state');
const events = require('../events');
const T = require('../timeparse');

const say = (ctx, text) => ctx.reply(text, ctx.isGroup && ctx.jid !== state.get('logGroup') ? 'owner' : 'here');

module.exports = {
  name: 'events',
  aliases: ['مواعيد'],
  desc: 'مواعيد الكالندر الجاية: !events | cancel <رقم> | ok/new/no <رقم> (للمستني تأكيد). 📌 = ميعاد إنت كتبته بنفسك',
  usage: '!events [cancel|ok|new|no <رقم>]',
  category: 'study',
  ownerOnly: true,
  async run(ctx) {
    const sub = (ctx.args[0] || '').toLowerCase();
    const id = Number(ctx.args[1]);
    const now = Math.floor(Date.now() / 1000);
    if (['cancel', 'الغاء', 'إلغاء', 'شيل', 'ok', 'تمام', 'no', 'لا', 'new', 'جديد'].includes(sub)) {
      if (!Number.isInteger(id)) return say(ctx, `اكتب الرقم: !events ${sub} 5`);
      if (['cancel', 'الغاء', 'إلغاء', 'شيل'].includes(sub)) {
        const r = await events.cancel(id);
        return say(ctx, r.ok ? `🗑️ لغيت: ${events.line(r.event, now)}` : `⚠️ مفيش ميعاد برقم ${id}`);
      }
      if (['new', 'جديد'].includes(sub)) {
        const r = await events.confirmPending(id, { asNew: true });
        return say(ctx, r.ok ? '✅ اتضاف كميعاد جديد.' : `⚠️ مفيش ميعاد مستني تأكيد برقم ${id}`);
      }
      if (['ok', 'تمام'].includes(sub)) {
        const r = await events.confirmPending(id);
        return say(ctx, r.ok ? '✅ تمام، اتنفّذ.' : `⚠️ مفيش ميعاد مستني تأكيد برقم ${id}`);
      }
      return say(ctx, events.rejectPending(id) ? '👍 تجاهلته.' : `⚠️ مفيش ميعاد مستني تأكيد برقم ${id}`);
    }
    await events.refreshFromGcal({ force: true }); // نقرا الكالندر الأول عشان القايمة تبقى حقيقية
    const up = events.listUpcoming(now - 3600, now + 60 * 86400);
    const pend = events.listPending();
    const out = [up.length ? `📅 *المواعيد الجاية*\n${up.map((e) => `#${e.id} ${events.line(e, now)}${e.gcal_id || e.origin === 'external' ? '' : ' ⚠️'}`).join('\n')}` : '📅 مفيش مواعيد جاية.'];
    if (up.some((e) => !e.gcal_id)) out.push('⚠️ = لسه مش متزامن مع Google Calendar');
    if (pend.length) out.push(`❓ *مستنية تأكيدك*\n${pend.map((p) => `#${p.id} ${p.title} — ${T.describe(p.start_ts, now, !!p.all_day)}`).join('\n')}\n(رد "تمام" أو !events ok <رقم>)`);
    return say(ctx, out.join('\n\n'));
  },
};
