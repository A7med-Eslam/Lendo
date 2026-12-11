'use strict';
// استدعاء مزودي الـ AI (Groq و Mistral): الاتنين بيدعموا نفس واجهة OpenAI chat/completions
const cfg = require('../config/ai');

class ProviderError extends Error {
  constructor(message, { status = 0, retryAfterMs = 0, kind = 'error' } = {}) {
    super(message);
    this.status = status;
    this.retryAfterMs = retryAfterMs;
    this.kind = kind;
  }
}

async function post(url, key, body) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), cfg.requestTimeoutMs);
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
  } catch (e) {
    throw new ProviderError(e.name === 'AbortError' ? 'انتهت مهلة الطلب' : `خطأ شبكة: ${e.message}`, { kind: e.name === 'AbortError' ? 'timeout' : 'network' });
  } finally { clearTimeout(timer); }

  const text = await res.text();
  if (!res.ok) {
    let detail = text.slice(0, 160);
    try { const j = JSON.parse(text); detail = j.error?.message || j.message || detail; } catch { /* نص عادي */ }
    const ra = Number(res.headers.get('retry-after'));
    throw new ProviderError(`HTTP ${res.status}: ${String(detail).slice(0, 160)}`, {
      status: res.status, retryAfterMs: ra > 0 ? ra * 1000 : 0,
    });
  }
  try { return JSON.parse(text); } catch { throw new ProviderError('رد غير مفهوم من المزود'); }
}

async function call({ provider, model, key, messages, json = false, maxTokens = 800, effort }) {
  const pc = cfg.providers[provider];
  const mc = pc.models[model] || {};
  const base = { model, messages, temperature: json ? 0.1 : 0.3, [pc.tokenParam]: maxTokens };
  const extras = {};
  if (mc.reasoning && effort) extras.reasoning_effort = effort;
  if (json) extras.response_format = { type: 'json_object' };

  const url = `${pc.baseUrl}/chat/completions`;
  let data;
  try {
    data = await post(url, key, { ...base, ...extras });
  } catch (e) {
    // لو المزود رفض باراميتر اختياري (400) نجرب من غيره
    if (e.status === 400 && Object.keys(extras).length) data = await post(url, key, base);
    else throw e;
  }

  const choice = data.choices?.[0];
  const text = choice?.message?.content;
  if (!text || !String(text).trim()) {
    throw new ProviderError(`رد فاضي (${choice?.finish_reason || 'سبب غير معروف'}) - غالبًا التوكنز خلصت في التفكير`, { kind: 'empty' });
  }
  const u = data.usage || {};
  return {
    text: String(text).trim(),
    usage: { prompt: u.prompt_tokens || 0, completion: u.completion_tokens || 0, total: u.total_tokens || 0 },
    finish: choice.finish_reason,
  };
}

module.exports = { call, ProviderError };
