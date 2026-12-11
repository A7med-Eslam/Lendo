'use strict';
// إعدادات مزودي الـ AI. الحدود هنا مبنية على الأرقام المنشورة وقت الكتابة (ديسمبر 2026)،
// وبتتغير، فالبوت كمان بيعتمد على ردود 429 الفعلية. عدّلها من هنا لو الحدود اتغيرت.
module.exports = {
  providers: {
    groq: {
      baseUrl: 'https://api.groq.com/openai/v1',
      tokenParam: 'max_completion_tokens',
      minIntervalMs: 2100, // 30 طلب في الدقيقة
      models: {
        'openai/gpt-oss-120b': { rpm: 30, rpd: 1000, tpm: 8000, tpd: 200000, reasoning: true },
        'openai/gpt-oss-20b': { rpm: 30, rpd: 1000, tpm: 8000, tpd: 200000, reasoning: true },
      },
    },
    mistral: {
      baseUrl: 'https://api.mistral.ai/v1',
      tokenParam: 'max_tokens',
      minIntervalMs: 1100, // طلب واحد في الثانية
      models: {
        'mistral-small-latest': { tpm: 500000 },
        'mistral-large-latest': { tpm: 500000 },
      },
    },
  },

  // لكل مهمة: ترتيب المحاولات [مزود، موديل]
  tasks: {
    default: [['groq', 'openai/gpt-oss-120b'], ['mistral', 'mistral-small-latest']],
    test: [['groq', 'openai/gpt-oss-120b'], ['mistral', 'mistral-small-latest']],
    parse: [['groq', 'openai/gpt-oss-20b'], ['groq', 'openai/gpt-oss-120b'], ['mistral', 'mistral-small-latest']],
    summary: [['groq', 'openai/gpt-oss-120b'], ['mistral', 'mistral-large-latest']],
  },

  // لما Groq يستهلك أكتر من النسبة دي من حد اليوم، الأولوية تروح للمزود التاني
  groqSoftShare: 0.7,
  requestTimeoutMs: 60000,
  badKeyCooldownMs: 10 * 60 * 1000,
  defaultCooldownMs: 60 * 1000,
};
