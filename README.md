# ليندو (Lendo)

> **English Summary:** Lendo is a self-hosted Node.js (20+) & Baileys WhatsApp bot built for university student cohorts. It features a crash-recovering Supervisor with GitHub auto-updates & rollback, SQLite (`node:sqlite`), multi-provider AI routing with failover and cooldowns (Groq → Mistral), automatic PII redaction before API calls, voice transcription, admin-announcement date extraction with Google Calendar sync, and a full group moderation pipeline.

الأساس: اتصال حساب البوت + نظام التحديث من GitHub + أوامر النظام + قاعدة بيانات + طبقة AI.
(جزء المذاكرة وجزء الدردشة والإدارة بيتضافوا في الإصدارات الجاية.)

## هيكل المشروع
```
index.js              # Supervisor: يشغّل البوت، يعيد تشغيله، ويرجّع النسخة القديمة لو تحديث وقع
config/settings.js    # الإعدادات (أرقام، ريبو، حدود الإرسال)
core/
  main.js             # نقطة الدخول الفعلية
  sessions.js         # اتصال واتساب (Baileys) + إعادة اتصال تلقائية
  output.js           # كل الرسايل الخارجة (طابور + تأخير + حد في الدقيقة)
  router.js           # قراءة الأوامر والصلاحيات
  registry.js         # تحميل الأوامر تلقائيًا
  updater.js          # التحديث من GitHub
  changelog.js        # صياغة ملخص التحديث
  db.js               # SQLite (node:sqlite) + المخطط
  state.js / logger.js / time.js
  commands/           # ملف لكل أمر: help, update, status, version, setlog, whoami
ai/
  router.js           # يجرب المزودين بالترتيب (Groq ثم Mistral) مع حدود وكولداون
  providers.js        # استدعاء الـ APIs
  redact.js           # إخفاء الأرقام والإيميلات قبل الإرسال
  chunk.js / usage.js # تقسيم النصوص وعدّاد الاستهلاك
chat/                 # جزء الدردشة والإدارة (حساب البوت في الجروبات)
  pipeline.js         # كل رسالة جروب: إدارة ثم دردشة
  moderation.js       # حظر، تايم أوت، منع نوع، ريأكت، anti-spam
  fingerprint.js      # بصمة المحتوى (نص/رابط/ميديا)
  persona.js, memory.js, groupinfo.js, identity.js, targets.js, util.js
  commands/           # ban, unban, banlist, target, untarget, mute, unmute, chat, chatreset
config/study.js       # مواعيد الملخصات، حد الـ 100 رسالة، فترة الهدوء
study/
  listener.js, parser.js, groups.js    # قراءة وحفظ رسايل الجروبات المتراقبة
  summarizer.js, prompts.js, format.js # التلخيص
  alerts.js, voice.js                  # التنبيهات الفورية وتفريغ الفويس
  assistant.js, timeparse.js           # المساعد بالكلام الطبيعي وحساب التواريخ
  reminders.js, events.js, gcal.js     # التذكيرات والمواعيد وGoogle Calendar
  extractor.js                         # استخراج المواعيد من رسايل الأدمنز
  scheduler.js                         # مواعيد الملخصات + ملخص العدد + التعويض
  commands/                            # !watch و !summary
config/ai.js          # المزودين والموديلات والحدود
config/keys.study.js, keys.chat.js   # مفاتيح منفصلة لكل جزء
CHANGELOG.json        # ملاحظات كل إصدار (بتتبعت على Testing بعد التحديث)
```

## التشغيل لأول مرة
1. أنشئ ريبو جديد على GitHub (مثلًا `lendo`) وارفع كل الملفات دي (من غير `node_modules` و`data` و`.env`).
2. على bot-hosting.net: ارفع الملفات، وخلي أمر التشغيل `node index.js` (أو `npm start`) والنسخة Node 20 أو أعلى.
3. اعمل ملف `.env` على الاستضافة (انسخ `.env.example`) واملأه:
   - `BOT_PHONE` رقم حساب البوت، و`OWNER_NUMBER` رقمك، و`GITHUB_REPO` زي `username/lendo`.
   - `GITHUB_TOKEN` اختياري، محتاجه بس لو الريبو Private (صلاحية قراءة فقط).
4. شغّل البوت. هتلاقي في الكونسول سطر `🔑 كود ربط حساب [bot]: XXXX-XXXX`.
   في واتساب حساب البوت: الأجهزة المرتبطة > ربط جهاز > الربط برقم الهاتف، وادخل الكود.
5. أضف حساب البوت لجروب Testing (ويفضل أدمن)، واكتب فيه `!setlog`.
6. جرّب `!` في الخاص أو في Testing: لازم تظهر قائمة الأوامر.

## التحديث
1. عدّل الملف المطلوب، وارفع رقم `version` في `package.json`، وأضف سطور الإصدار الجديد في `CHANGELOG.json`.
2. ارفع التعديل على GitHub، واكتب `!update`. (`!update force` لو عدّلت من غير ما تغيّر الإصدار.)
3. البوت بيسحب، ويفحص الكود، ويعمل نسخة احتياطية، ويعيد التشغيل، وبيبعت ملخص التحديث على Testing.
   لو التحديث الجديد وقع 3 مرات ورا بعض، بيرجع للنسخة القديمة لوحده.

## مهم
- فولدر `data/` (الجلسة والحالة والنسخ الاحتياطية) و`.env` **مش بيترفعوا على GitHub** ومش بيتلمسوا في التحديث.
- لو غيّرت `index.js` نفسه (الـ Supervisor)، تغييره بيشتغل بعد restart كامل من لوحة الاستضافة.
- مينفعش نسخة قديمة من ليندو ونسخة جديدة يشتغلوا على نفس جلسة واتساب في نفس الوقت.

## مفاتيح الـ AI
- Groq: console.groq.com > API Keys. Mistral: console.mistral.ai (خطة Experiment المجانية).
- حط المفاتيح في `.env` على الاستضافة (`STUDY_GROQ_API_KEYS` و`STUDY_MISTRAL_API_KEYS`)، وبعدها `!ai test` للتأكد.
- حدود Groq بتتحسب على الحساب/المنظمة، فإضافة أكتر من مفتاح من نفس الحساب مش بتزود الحد.
- خطة Mistral المجانية ممكن تستخدم الطلبات في التدريب، عشان كده الأرقام والإيميلات بتتخفى قبل الإرسال (الروابط بتفضل).

## Google Calendar (مرة واحدة)
1. console.cloud.google.com: اعمل Project، وفعّل **Google Calendar API**.
2. IAM & Admin > Service Accounts > Create. بعد ما تتعمل: Keys > Add key > JSON، وحمّل الملف.
3. افتح Google Calendar (من الكمبيوتر) > إعدادات التقويم بتاعك > **Share with specific people** > ضيف إيميل الـ service account (`...@...iam.gserviceaccount.com`) بصلاحية **Make changes to events**.
4. على الاستضافة: ارفع الملف كـ `data/google-sa.json` (أو حط محتواه في `GOOGLE_SA_JSON`)، وحط في `.env`: `GOOGLE_CALENDAR_ID=إيميل-تقويمك`.
5. اكتب `!gcal test` في الخاص: لازم يطلع ✅ لإضافة وقراءة وحذف ميعاد تجريبي.
- الـ service account مش بيقدر يدعو حد للميعاد (ده قيد من Google)، بس بيضيف ويعدّل ويحذف.

## جزء الدردشة والإدارة (حساب البوت)
- ضيف حساب البوت للجروب، و**خليه أدمن** (من غير كده مش هيقدر يمسح رسايل الناس).
- حط مفاتيح الدردشة في `.env` (منفصلة عن المذاكرة): `CHAT_GROQ_API_KEYS` و/أو `CHAT_MISTRAL_API_KEYS`. الأفضل حساب Groq تاني، لأن حد Groq على الحساب مش على المفتاح.
- `!chat` جوه الجروب لتشغيل/إيقاف دردشة ليندو. بيرد على: منشن، أو اسمه (ليندو/lendo)، أو reply على رسالة منه. بيتجاهل @all.
- الأوامر (للمالك بس، وبتتمسح رسالتك تلقائيًا، والردود في جروب Testing):
  - `!ban` (reply) / `!unban` (reply أو رقم) / `!banlist`
  - `!target @شخص` (تايم أوت 5 دقايق) | `!target @شخص 10m` | `!target @شخص 😂` (ريأكت تلقائي) | `!untarget`
  - `!mute @شخص فويس|ستيكر|صور|فيديو|جيف|ملفات|روابط|نص [مدة]` | `!unmute`
  - `!chat` | `!chatreset`
  - أي أمر فيه @شخص ممكن تعمله reply على رسالته بدل المنشن.
- واتساب مفيهوش كتم عضو حقيقي: التايم أوت = البوت بيمسح رسايل الشخص طول المدة.
