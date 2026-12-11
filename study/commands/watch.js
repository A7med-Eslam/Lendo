'use strict';
// !watch : إدارة جروبات الدفعة اللي حسابك الشخصي بيراقبها (قراءة فقط)
const sessions = require('../../core/sessions');
const state = require('../../core/state');
const settings = require('../../config/settings');
const groups = require('../groups');

const LISTING_TTL = 60 * 60 * 1000;
const MAX_MSG = 3500;

// رد الأمر: في الخاص أو Testing زي ما اتكتب. لو اتكتب في جروب تاني، الرد على الخاص (مش هنفضح أسامي الجروبات هناك)
const say = (ctx, text) => ctx.reply(text, ctx.isGroup && ctx.jid !== state.get('logGroup') ? 'owner' : 'here');

async function sayLong(ctx, header, lines) {
  let buf = header;
  for (const line of lines) {
    if (buf.length + line.length + 1 > MAX_MSG) { await say(ctx, buf); buf = ''; }
    buf += (buf ? '\n' : '') + line;
  }
  if (buf) await say(ctx, buf);
}

const fmt = (g, i) => `${i + 1}. ${groups.isWatched(g.jid) ? '✅' : '⬜'} ${g.name} (${g.size})`;

function storeListing(items) {
  state.set('watchListing', { at: Date.now(), items: items.map((g, i) => ({ n: i + 1, jid: g.jid, name: g.name })) });
}

async function showList(ctx, api) {
  const items = await groups.allGroups(api, { force: true });
  storeListing(items);
  if (!items.length) return say(ctx, 'ℹ️ حسابك مش في أي جروب.');
  await sayLong(ctx, `📋 *جروباتك* (${items.length}) — ✅ = متراقب\nللإضافة: !watch add 3 5 8  |  للإزالة: !watch remove 3\n`, items.map(fmt));
}

function showWatched(ctx) {
  const w = groups.watchedList();
  if (!w.length) return say(ctx, 'ℹ️ مفيش جروبات متراقبة لسه.\nاكتب !watch list لعرض جروباتك وبعدين !watch add <رقم>.');
  return say(ctx, [`👁️ *الجروبات المتراقبة* (${w.length})`, ...w.map((g) => `• ${g.name}`), '', 'التعديل: !watch list ثم add/remove بالرقم'].join('\n'));
}

// يحوّل الأرقام أو الاسم إلى جروبات
async function resolve(ctx, api, args) {
  if (args.every((a) => /^\d+$/.test(a))) {
    const l = state.get('watchListing');
    if (!l || Date.now() - l.at > LISTING_TTL) {
      await say(ctx, '⚠️ الأرقام بتعتمد على آخر قايمة. اكتب !watch list الأول وبعدين استخدم الأرقام.');
      return null;
    }
    const found = []; const missing = [];
    for (const a of args) {
      const it = l.items.find((x) => x.n === Number(a));
      if (it) found.push(it); else missing.push(a);
    }
    if (missing.length) await say(ctx, `⚠️ أرقام مش موجودة في القايمة: ${missing.join(', ')}`);
    return found;
  }

  const items = await groups.allGroups(api);
  storeListing(items);
  const matches = groups.findByName(items, args.join(' '));
  if (!matches.length) { await say(ctx, `⚠️ مفيش جروب اسمه قريب من "${args.join(' ')}". جرب !watch list.`); return null; }
  if (matches.length > 1) {
    await sayLong(ctx, `⚠️ لقيت ${matches.length} جروبات بالاسم ده، اختار بالرقم (مثلًا !watch add ${items.indexOf(matches[0]) + 1}):\n`,
      matches.map((g) => fmt(g, items.indexOf(g))));
    return null;
  }
  return [{ jid: matches[0].jid, name: matches[0].name }];
}

module.exports = {
  name: 'watch',
  aliases: ['مراقبة'],
  desc: 'جروبات الدفعة المتراقبة: !watch list | add <رقم/اسم> | remove <رقم/اسم>',
  usage: '!watch [list|add|remove]',
  category: 'study',
  ownerOnly: true,
  async run(ctx) {
    const sub = (ctx.args[0] || '').toLowerCase();
    if (!sub || sub === 'show') return showWatched(ctx);

    const s = sessions.get('main');
    if (!settings.enableMain) return say(ctx, '⚠️ حسابك الشخصي مش مفعّل. ضيف ENABLE_MAIN=1 في .env وأعد التشغيل، وامسح الـ QR من واتساب حسابك.');
    if (!s || s.status !== 'open') return say(ctx, '⚠️ حسابك الشخصي مش متصل دلوقتي. شوف !status.');
    const api = s.api;

    if (sub === 'list' || sub === 'ls') return showList(ctx, api);

    const add = ['add', 'اضف', 'أضف'].includes(sub);
    const remove = ['remove', 'rm', 'شيل', 'ازالة', 'إزالة'].includes(sub);
    if (!add && !remove) return say(ctx, 'استخدم: !watch list | !watch add <رقم أو اسم> | !watch remove <رقم أو اسم>');
    if (ctx.args.length < 2) return say(ctx, `اكتب رقم أو اسم الجروب، مثلًا: !watch ${sub} 3`);

    const targets = await resolve(ctx, api, ctx.args.slice(1));
    if (!targets) return;
    if (!targets.length) return;

    const lines = [];
    for (const t of targets) {
      const was = groups.isWatched(t.jid);
      if (add) { groups.addWatched(t.jid, t.name); lines.push(`${was ? 'ℹ️ كان متضاف' : '✅ اتضاف'}: ${t.name}`); }
      else { groups.removeWatched(t.jid); lines.push(`${was ? '🗑️ اتشال' : 'ℹ️ مكانش متراقب'}: ${t.name}`); }
    }
    lines.push('', `المتراقب دلوقتي: ${groups.watchedList().length} جروب`);
    await say(ctx, lines.join('\n'));
  },
};
