# XHTTP Relay لـ cPanel

هذه نسخة جاهزة للتشغيل على استضافة cPanel التي توفر **Application Manager / Node.js Selector** مع Passenger. التطبيق عبارة عن relay streaming: يستقبل طلب HTTP/HTTPS ثم يمرر المسار والاستعلام إلى خادم upstream محدد في `TARGET_DOMAIN` ويعيد الاستجابة كما هي تقريبًا.

> هذه النسخة لا تحتاج إلى Docker أو قاعدة بيانات أو خدمة Node خارجية. ملف التشغيل هو `index.js`، ويستمع إلى المنفذ الذي يحقنه cPanel في المتغير `PORT`.

## المتطلبات

- cPanel مع **Setup Node.js App** أو **Application Manager**.
- Node.js 18 أو أحدث.
- نطاق أو نطاق فرعي موجّه إلى حساب cPanel.
- صلاحية الاتصال الصادر من الاستضافة إلى عنوان `TARGET_DOMAIN`.

## النشر من GitHub

1. من cPanel افتح **Files → Git Version Control** واستنسخ المستودع، أو ارفع محتوياته إلى مجلد مثل:
   `~/xhttp-relay`
2. افتح **Software → Setup Node.js App → Create Application**.
3. استخدم الإعدادات التالية:

   | الإعداد | القيمة المقترحة |
   |---|---|
   | Node.js version | `18` أو أحدث |
   | Application mode | `Production` |
   | Application root | `xhttp-relay` |
   | Application URL | النطاق/النطاق الفرعي المطلوب |
   | Application startup file | `index.js` |

4. أنشئ التطبيق ثم اضغط **Run NPM Install**. لا توجد اعتماديات خارجية، لكن هذه الخطوة تنشئ بيئة التطبيق بالطريقة الصحيحة في cPanel.
5. أضف متغيرات البيئة من قسم **Environment variables**:

   | المتغير | القيمة |
   |---|---|
   | `TARGET_DOMAIN` | عنوان الخادم الهدف، مثل `https://example.com:443` |
   | `HOST` | `0.0.0.0` |

   اترك `PORT` لـ cPanel/Passenger؛ لا تستبدله عادةً بقيمة ثابتة.
6. احفظ الإعداد واضغط **Restart**.

يمكن استخدام [`.env.example`](.env.example) كمرجع فقط. cPanel لا يقرأ ملف `.env` تلقائيًا في كل الإعدادات؛ الأفضل إدخال القيم من شاشة التطبيق.

## النشر عبر Terminal في cPanel

إذا كان Git وSSH متاحين:

```bash
cd ~
git clone https://github.com/alrufaaey-yahoo/back4app-xhttp-relay.git xhttp-relay
cd xhttp-relay
npm install --omit=dev
npm run check
```

بعد ذلك اربط المجلد بتطبيق Node.js من **Setup Node.js App**، واجعل `index.js` ملف البدء، وأضف `TARGET_DOMAIN` من إعدادات التطبيق.

## التحقق بعد التشغيل

افتح المسار التالي من المتصفح أو باستخدام `curl`:

```bash
curl -i https://your-subdomain.example.com/health
```

يجب أن يعيد التطبيق حالة `200` وJSON شبيهًا بالتالي:

```json
{"status":"ok","upstream":"https://example.com","timestamp":"..."}
```

ولفحص الترحيل نفسه:

```bash
curl -i https://your-subdomain.example.com/path?key=value
```

سيتم تمرير `/path?key=value` إلى `TARGET_DOMAIN`.

## ملاحظات التشغيل

- لا تضع أسرارًا أو بيانات دخول داخل `index.js` أو المستودع؛ استخدم متغيرات البيئة.
- يمرر التطبيق جسم الطلب مباشرةً، لذلك يدعم GET وPOST والطلبات المتدفقة بدل تخزينها في الذاكرة.
- يتم حذف رؤوس proxy وhop-by-hop التي قد تتعارض مع Passenger، مع تمرير عنوان العميل في `X-Forwarded-For` عند توفره.
- إذا ظهر `502 Bad Gateway` فتحقق من أن الخادم الهدف يسمح باتصالات cPanel الصادرة وأن شهادة TLS صحيحة.
- إذا كان التطبيق خلف Cloudflare أو Proxy آخر، تأكد من أن النطاق الفرعي موجّه إلى cPanel وأن SSL مفعّل.

## التشغيل المحلي

```bash
TARGET_DOMAIN=https://example.com PORT=3000 npm start
curl -i http://127.0.0.1:3000/health
```

## الفرق عن نسخة Back4App

أزيل الاعتماد التشغيلي على Docker وBack4App، وأصبح upstream قابلًا للتغيير من متغير البيئة، كما أضيفت معالجة مناسبة لإيقاف Passenger، وتنظيف رؤوس HTTP، والتحقق من `TARGET_DOMAIN`، ومسار health check متوافق مع cPanel.
