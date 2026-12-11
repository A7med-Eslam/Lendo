'use strict';
// موجّه الـ AI: بيجرب المزودين بالترتيب، ويحوّل لو واحد فشل أو وصل لحده
// scope = 'study' أو 'chat': كل scope له مفاتيحه، وممنوع التشارك بينهم.
const cfg = require('../config/ai');
const providers = require('./providers');
const usage = require('./usage');
const { redact } = require('./redact');
const { estimateTokens } = require('./chunk');
const log = require('../core/logger');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class AllProvidersFailed extends Error {
  constructor(attempts) {
    super('كل مزودي الـ AI فشلوا أو مش متاحين دلوقتي');
    this.attempts = attempts;
  }
}

function extractJson(text) {
  const t = String(text).replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim();
  try { return JSON.parse(t); } catch { /* نحاول نستخرج */ }
  for (const [open, close] of [['{', '}'], ['[', ']']]) {
    const a = t.indexOf(open); const b = t.lastIndexOf(close);
    if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* next */ } }
  }
  return undefined;
}

function createRouter(scope) {
  if (scope !== 'study' && scope !== 'chat') throw new Error(`scope غير معروف: ${scope}`);
  const keys = scope === 'study' ? require('../config/keys.study') : require('../config/keys.chat');

  const cool = new Map(); // "provider|model" -> وقت انتهاء الكولداون
  const bad = new Map(); // key -> وقت انتهاء الحظر المؤقت
  const rr = {}; // round-robin للمفاتيح
  const turns = {}; // طابور لكل مزود (احترام الـ rate limit)
  const lastCall = {};
  const recent = {}; // "provider|model" -> [{t, tokens}] آخر دقيقة (لحد التوكنز في الدقيقة)

  function waitTurn(provider) {
    const min = cfg.providers[provider].minIntervalMs || 0;
    const p = (turns[provider] || Promise.resolve()).then(async () => {
      const wait = (lastCall[provider] || 0) + min - Date.now();
      if (wait > 0) await sleep(wait);
      lastCall[provider] = Date.now();
    });
    turns[provider] = p.catch(() => {});
    return p;
  }

  function keyOrder(provider, list) {
    const now = Date.now();
    const ok = list.filter((k) => !(bad.get(k) > now));
    if (!ok.length) return [];
    const i = (rr[provider] = ((rr[provider] ?? -1) + 1) % ok.length);
    return [...ok.slice(i), ...ok.slice(0, i)];
  }

  const limitsOf = (c) => cfg.providers[c.provider].models[c.model] || {};
  const softOver = (c) => {
    if (c.provider !== 'groq') return false;
    const lim = limitsOf(c);
    return lim.tpd && usage.usedToday(c.provider, c.model).tokens > lim.tpd * cfg.groqSoftShare;
  };

  const WINDOW_MS = 60 * 1000;
  function windowInfo(id, lim, need) {
    const now = Date.now();
    const arr = (recent[id] = (recent[id] || []).filter((e) => now - e.t < WINDOW_MS));
    const used = arr.reduce((a, e) => a + e.tokens, 0);
    if (!lim.tpm || used + need <= lim.tpm) return { ok: true };
    // نستنى لحد ما أقدم الطلبات تخرج من نافذة الدقيقة وتفضى مساحة كفاية
    let free = lim.tpm - used; let wait = 0;
    for (const e of arr) { free += e.tokens; wait = e.t + WINDOW_MS - now; if (free >= need) break; }
    return { ok: false, waitMs: Math.max(500, wait) };
  }

  async function chat({ task = 'default', messages, json = false, maxTokens = 800, effort = 'low', redactInput = true }) {
    const t0 = Date.now();
    let redactions = 0;
    const msgs = messages.map((m) => {
      if (!redactInput || m.role === 'system') return { ...m };
      const r = redact(m.content);
      redactions += r.count;
      return { ...m, content: r.text };
    });
    const need = msgs.reduce((a, m) => a + estimateTokens(m.content), 0) + maxTokens;

    let attempts = [];
    let waitMs = 0; // لو كل المرشحين مأجلين، بنستنى أقرب واحد
    const round = async () => {
      const chain = (cfg.tasks[task] || cfg.tasks.default).map(([provider, model]) => ({ provider, model }));
      const ordered = [...chain.filter((c) => !softOver(c)), ...chain.filter((c) => softOver(c))];
      attempts = [];
      waitMs = 0;

      for (const c of ordered) {
        const id = `${c.provider}|${c.model}`;
        const list = keys[c.provider] || [];
        if (!list.length) { attempts.push({ ...c, skipped: 'no_key' }); continue; }
        const cd = cool.get(id);
        if (cd > Date.now()) { attempts.push({ ...c, skipped: 'cooldown', secs: Math.ceil((cd - Date.now()) / 1000) }); const w = cd - Date.now(); waitMs = waitMs ? Math.min(waitMs, w) : w; continue; }
        const lim = limitsOf(c);
        if (lim.tpm && need > lim.tpm) { attempts.push({ ...c, skipped: 'too_big', need }); continue; }
        const win = windowInfo(id, lim, need);
        if (!win.ok) { attempts.push({ ...c, skipped: 'tpm_window', secs: Math.ceil(win.waitMs / 1000) }); waitMs = waitMs ? Math.min(waitMs, win.waitMs) : win.waitMs; continue; }
        const used = usage.usedToday(c.provider, c.model);
        if (lim.rpd && used.requests >= lim.rpd) { attempts.push({ ...c, skipped: 'daily_requests' }); continue; }
        if (lim.tpd && used.tokens + need > lim.tpd) { attempts.push({ ...c, skipped: 'daily_tokens' }); continue; }

        const order = keyOrder(c.provider, list);
        if (!order.length) { attempts.push({ ...c, skipped: 'bad_keys' }); continue; }

        let lastErr = null;
        for (const key of order) {
          await waitTurn(c.provider);
          try {
            const r = await providers.call({ provider: c.provider, model: c.model, key, messages: msgs, json, maxTokens, effort });
            const tokens = r.usage.total || need;
            usage.add(scope, c.provider, c.model, { requests: 1, tokens });
            (recent[id] = recent[id] || []).push({ t: Date.now(), tokens });
            const out = { text: r.text, provider: c.provider, model: c.model, tokens, ms: Date.now() - t0, redactions, attempts: [...attempts, { ...c, ok: true }] };
            if (json) {
              out.data = extractJson(r.text);
              if (out.data === undefined) throw new providers.ProviderError('الرد مش JSON صالح', { kind: 'bad_json' });
            }
            return out;
          } catch (e) {
            lastErr = e;
            usage.add(scope, c.provider, c.model, { requests: 1, errors: 1 });
            if (e.status === 401 || e.status === 403) {
              bad.set(key, Date.now() + cfg.badKeyCooldownMs);
              log.error(`[ai:${scope}] مفتاح ${c.provider} مرفوض (${e.status}) - اتأكد منه`);
              continue; // نجرب مفتاح تاني لنفس المزود
            }
            if (e.status === 429) cool.set(id, Date.now() + (e.retryAfterMs || cfg.defaultCooldownMs));
            else if (e.status >= 500 || e.kind === 'timeout' || e.kind === 'network') cool.set(id, Date.now() + 30000);
            break;
          }
        }
        attempts.push({ ...c, failed: String(lastErr?.message || 'فشل').slice(0, 140), status: lastErr?.status || 0 });
      }
      return null;
    };
    let result = await round();
    if (result) return result;
    // لو السبب الوحيد إن الكل لسه في كولداون أو نافذة التوكنز: نستنى أقرب واحد ونجرب مرة كمان
    const onlyWaiting = attempts.length && attempts.every((a) => a.skipped === 'cooldown' || a.skipped === 'tpm_window' || a.skipped === 'no_key');
    if (onlyWaiting && waitMs > 0 && waitMs <= 65000) {
      await sleep(waitMs + 200);
      result = await round();
      if (result) return result;
    }
    throw new AllProvidersFailed(attempts);
  }

  function status() {
    const rows = [];
    for (const [provider, pc] of Object.entries(cfg.providers)) {
      const n = (keys[provider] || []).length;
      for (const [model, lim] of Object.entries(pc.models)) {
        const u = usage.usedToday(provider, model);
        const cd = cool.get(`${provider}|${model}`);
        rows.push({
          provider, model, keys: n, used: u, limits: lim,
          cooldownSecs: cd > Date.now() ? Math.ceil((cd - Date.now()) / 1000) : 0,
        });
      }
    }
    return rows;
  }

  return { chat, status, scope };
}

module.exports = { createRouter, AllProvidersFailed, extractJson };
