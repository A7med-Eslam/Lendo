'use strict';
// تفريغ الصوت بـ Groq Whisper (مفاتيح المذاكرة بس). الحد اليومي بالثواني بيتتابع في api_usage.
const cfg = require('../config/ai');
const keys = require('../config/keys.study');
const usage = require('./usage');
const log = require('../core/logger');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let coolUntil = 0;
let last = 0;
let turn = Promise.resolve();
let rr = -1;
const badKeys = new Map();

// Whisper أحيانًا بيألف جمل معروفة لما الصوت صامت أو فيه ضوضاء
const HALLUCINATIONS = [/ترجمه نانسي قنقر/, /اشترك(وا)? في القناه/, /شكرا على المشاهده/, /thanks for watching/i, /^thank you\.?$/i, /subtitles by/i];
const norm = (s) => String(s || '').toLowerCase().replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/ة/g, 'ه').replace(/[أإآ]/g, 'ا').replace(/[^\p{L}\p{N}\s.]/gu, ' ').replace(/\s+/g, ' ').trim();
const isHallucination = (t) => t.length < 2 || HALLUCINATIONS.some((re) => re.test(norm(t)));

function nextKey() {
  const now = Date.now();
  const ok = keys.groq.filter((k) => !(badKeys.get(k) > now));
  if (!ok.length) return null;
  rr = (rr + 1) % ok.length;
  return ok[rr];
}

function throttle() {
  const p = turn.then(async () => {
    const wait = last + cfg.transcription.minIntervalMs - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
  });
  turn = p.catch(() => {});
  return p;
}

async function transcribe(buffer, { seconds = 0, mime = 'audio/ogg' } = {}) {
  const t = cfg.transcription;
  if (!keys.groq.length) throw new Error('مفيش مفتاح Groq للمذاكرة (STUDY_GROQ_API_KEYS)');
  if (coolUntil > Date.now()) throw new Error('التفريغ في كولداون مؤقت');
  const used = usage.usedToday('groq', t.model).tokens; // في صفوف الصوت: tokens = ثواني
  if (used + seconds > t.dailySeconds * 0.9) throw new Error('خلص حد التفريغ اليومي');

  const key = nextKey();
  if (!key) throw new Error('مفاتيح Groq مرفوضة');
  await throttle();

  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mime }), 'voice.ogg');
  form.append('model', t.model);
  form.append('language', t.language);
  form.append('response_format', 'json');
  form.append('temperature', '0');
  form.append('prompt', t.prompt);

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), t.timeoutMs);
  let res;
  try {
    res = await fetch(t.url, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form, signal: ctrl.signal });
  } catch (e) {
    usage.add('study', 'groq', t.model, { requests: 1, tokens: 0, errors: 1 });
    throw new Error(e.name === 'AbortError' ? 'انتهت مهلة التفريغ' : `خطأ شبكة: ${e.message}`);
  } finally { clearTimeout(timer); }

  if (!res.ok) {
    usage.add('study', 'groq', t.model, { requests: 1, tokens: 0, errors: 1 });
    let detail = '';
    try { detail = (await res.json()).error?.message || ''; } catch { /* ignore */ }
    if (res.status === 429) { coolUntil = Date.now() + (Number(res.headers.get('retry-after')) || 60) * 1000; }
    if (res.status === 401 || res.status === 403) { badKeys.set(key, Date.now() + 10 * 60 * 1000); log.error('[ai:transcribe] مفتاح Groq مرفوض'); }
    throw new Error(`HTTP ${res.status}${detail ? `: ${detail.slice(0, 120)}` : ''}`);
  }
  const j = await res.json();
  usage.add('study', 'groq', t.model, { requests: 1, tokens: Math.ceil(seconds) });
  const text = String(j.text || '').trim();
  return isHallucination(text) ? '' : text;
}

module.exports = { transcribe, isHallucination };
