'use strict';
// مفاتيح الـ AI الخاصة بجزء الدردشة فقط (ممنوع تتشارك مع جزء المذاكرة)
require('./settings'); // يحمّل .env
const list = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);

module.exports = {
  groq: list(process.env.CHAT_GROQ_API_KEYS),
  mistral: list(process.env.CHAT_MISTRAL_API_KEYS),
};
