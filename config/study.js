'use strict';
// إعدادات جزء المذاكرة (كل الأوقات بتوقيت القاهرة)
module.exports = {
  // مواعيد الملخصات المجدولة (ساعات بنظام 24): 12ص، 8ص، 12م، 5م، 10م
  slotHours: [0, 8, 12, 17, 22],

  // فترة الهدوء: مفيش ملخص "كل 100 رسالة" فيها (الملخص المجدول 12ص و8ص بيشتغلوا عادي)
  quiet: { fromHour: 0, toHour: 8 },

  // ملخص تلقائي لما يتجمع العدد ده من الرسايل الجديدة (إجمالي كل الجروبات)
  countThreshold: 100,
  countCooldownMin: 10,

  // لو الملخص فشل: إعادة المحاولة بعد (دقايق)
  retryMinutes: [10, 20, 40],

  // لو فات ميعاد ملخص أكتر من كده (دقايق) وإحنا بنعوضه، بنكتب إنه اتأخر
  lateAfterMin: 30,

  // الـ AI
  chunkTokens: 3200, // أقصى حجم رسايل في طلب واحد (حد Groq 8K توكن/دقيقة)
  mapMaxTokens: 800,
  finalMaxTokens: 1400, // بيشمل توكنز التفكير عند موديلات الـ reasoning
  maxMessageChars: 600, // الرسالة الطويلة بتتقص

  // الملفات في آخر الملخص
  maxAttachmentsPerGroup: 8,

  // التنبيهات الفورية (بتتبعت في الخاص في أي وقت، حتى في فترة الهدوء، وبتفضل موجودة في الملخص الجاي)
  alerts: {
    reactionThreshold: 10, // التنبيه لما التفاعلات تبقى أكتر من الرقم ده
    nameAliases: ['احمد اسلام', 'ahmed eslam', 'ahmed islam', 'a7med eslam', 'ahmad eslam'],
    adminMedia: true, // ملف/فويس/صورة مهمة من أدمن
    // كلمات بتخلي فويس أو صورة (بكابشن) من أدمن تتعتبر مهمة. المستندات من الأدمن مهمة دايمًا.
    importantKeywords: [
      'امتحان', 'امتحانات', 'اختبار', 'كويز', 'quiz', 'exam', 'midterm', 'ميدتيرم', 'ميد ترم', 'final', 'فاينل', 'فينال', 'test', 'تيست', 'تسليم', 'deadline', 'assignment', 'اسايمنت', 'اسنمنت',
      'ميعاد', 'موعد', 'جدول', 'اتأجل', 'تأجيل', 'اتغير', 'تغيير', 'اتلغي', 'الغاء', 'مهم', 'ضروري', 'محاضره',
      'سكشن', 'سيكشن', 'section', 'lecture', 'lab', 'نتيجه', 'درجات', 'ريزلت', 'result', 'project', 'بروجكت',
    ],
  },

  // التقويم والتذكيرات
  calendar: {
    timeZone: 'Africa/Cairo',
    durationMin: { exam: 120, quiz: 60, assignment: 30, lecture: 90, section: 90, other: 60 },
    autoConfidence: 0.8, // أقل من كده: بيسألك قبل الإضافة
    // تذكيرات واتساب قبل الحدث (بالدقايق)
    remindBefore: { exam: [1440, 120], quiz: [1440, 120], assignment: [1440, 180], lecture: [60], section: [60], other: [60] },
    // تنبيهات Google Calendar نفسها
    gcalReminders: [{ method: 'popup', minutes: 1440 }, { method: 'popup', minutes: 60 }],
    extractMaxAgeHours: 48, // مش بنحلل رسايل أقدم من كده
    pendingTtlHours: 72, // الحدث المحتمل بيتشال لو مفيش رد
  },

  // المساعد (الكلام الطبيعي في الخاص)
  assistant: {
    maxMessageAgeHours: 12,
    contextTurns: 8,
    contextTtlHours: 6,
  },

  // تفريغ الفويس (Groq Whisper)
  voice: {
    maxSeconds: 240, // أطول من كده منفرّغهوش
    maxBytes: 5 * 1024 * 1024,
    waitIdleMs: 60000, // الملخص بيستنى التفريغ الجاري المدة دي
  },
};
