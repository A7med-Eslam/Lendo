'use strict';
const T = require('../study/timeparse');
const cfg = require('../config/chat');

const TYPE_AR = { text: 'رسالة', sticker: 'ستيكر', image: 'صورة', video: 'فيديو', gif: 'جيف', voice: 'فويس', audio: 'ملف صوتي', document: 'ملف', poll: 'استطلاع', link: 'رابط' };
const MUTE_WORDS = {
  voice: ['voice', 'audio', 'فويس', 'فويسات', 'صوت', 'اصوات', 'ريكورد', 'ريكوردات'],
  sticker: ['sticker', 'stickers', 'ستيكر', 'ستيكرز', 'استيكر', 'استيكرات', 'ستيكرات'],
  image: ['image', 'images', 'photo', 'photos', 'pic', 'pics', 'صوره', 'صور', 'صورة'],
  video: ['video', 'videos', 'فيديو', 'فيديوهات'],
  gif: ['gif', 'gifs', 'جيف', 'جيفات'],
  document: ['file', 'files', 'doc', 'document', 'pdf', 'ملف', 'ملفات'],
  link: ['link', 'links', 'رابط', 'روابط', 'لينك', 'لينكات'],
  text: ['text', 'نص', 'كلام', 'رسايل', 'رسائل', 'كتابة'],
};
const foldWord = (w) => String(w).toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');

function parseMuteType(word) {
  const w = foldWord(word);
  for (const [type, words] of Object.entries(MUTE_WORDS)) if (words.map(foldWord).includes(w)) return type;
  return null;
}

// "5m" "10 دقايق" "2h" "ساعتين" "1d" => ثواني (من غير وحدة = دقايق)
function parseDuration(token) {
  const t = foldWord(T.normDigits(token)).trim();
  if (t === 'ساعتين') return 7200;
  if (t === 'يومين') return 172800;
  if (t === 'دقيقتين') return 120;
  const m = t.match(/^(\d+(?:\.\d+)?)\s*(m|min|mins|minute|minutes|د|دقيقه|دقايق|h|hr|hrs|hour|hours|س|ساعه|ساعات|d|day|days|ي|يوم|ايام)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  const u = m[2] || 'm';
  const mult = /^(h|hr|hrs|hour|hours|س|ساعه|ساعات)$/.test(u) ? 3600 : /^(d|day|days|ي|يوم|ايام)$/.test(u) ? 86400 : 60;
  const sec = Math.round(n * mult);
  if (!(sec >= 30) || sec > cfg.maxActionMinutes * 60) return null;
  return sec;
}

function fmtDuration(sec) {
  const m = Math.round(sec / 60);
  if (m < 60) return m === 1 ? 'دقيقة' : m === 2 ? 'دقيقتين' : m <= 10 ? `${m} دقايق` : `${m} دقيقة`;
  const h = Math.round(sec / 3600);
  if (h < 24) { if (m % 60 === 0) return h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : h <= 10 ? `${h} ساعات` : `${h} ساعة`; return `${Math.floor(m / 60)} ساعة و${m % 60} دقيقة`; }
  const d = Math.round(sec / 86400);
  return d === 1 ? 'يوم' : d === 2 ? 'يومين' : `${d} أيام`;
}

const seg = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('en', { granularity: 'grapheme' }) : null;
// أول إيموجي في النص (أو null)
function parseEmoji(token) {
  const s = String(token || '').trim();
  if (!s || !/\p{Extended_Pictographic}/u.test(s)) return null;
  const first = seg ? [...seg.segment(s)][0].segment : [...s][0];
  return /\p{Extended_Pictographic}/u.test(first) ? first : null;
}

module.exports = { TYPE_AR, parseMuteType, parseDuration, fmtDuration, parseEmoji };
