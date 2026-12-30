# غرفة الأشعة الافتراضية | Virtual X-Ray Room

محاكي تعليمي ثلاثي الأبعاد للأشعة الرقمية (DR) وفيزياء التصوير الشعاعي يعمل مباشرة في المتصفح على الحاسوب والجوال، بواجهة عربية-أولاً (RTL) مع مصطلحات ثنائية اللغة وتبديل فوري بين العربية والإنجليزية.

A self-contained, responsive 3D digital radiography (DR) and X-ray physics web simulator built for radiography students on desktop and mobile browsers, featuring an Arabic-first RTL interface with instant AR/EN switching and zero external CDN dependencies.

> **تنبيه تعليمي | Educational Notice**  
> هذا التطبيق محاكي تعليمي مخصص لطلبة الأشعة والأجهزة، **وليس للاستخدام السريري أو التشخيص الطبي**. قيم الجرعة (`ESD`، `DAP`، `EI`) ونسب التشتت تقديرات تعليمية تقريبية، مع خيار مقياس الضبابية البصري التعليمي (`×3.5` افتراضياً مقابل `×1.0` الفيزيائي) وطبقة نسيجية إجرائية اختيارية داخل الرئة والعظم (قابلة للتعطيل).  
> This simulator is for educational training only and **not for clinical diagnosis**. Dose values (`ESD`, `DAP`, `EI`) and scatter ratios are simplified educational estimates. The default focal-spot blur scale (`×3.5` Educational Visual vs. `×1.0` Physical) and optional procedural lung/bone micro-detail layer are disclosed in the in-app Notice dialog.

---

## أوضاع التعلم الأربعة | Four Learning Modes

1. **غرفة الأشعة الافتراضية (Virtual X-Ray Room):** بيئة DR ثلاثية الأبعاد (أنبوبة معلّقة على سكك سقفية، محدد بضوء حقل متقاطع، طاولة تصوير، حامل صدر عمودي، ومقصورة تحكم) مع تحريك مباشر للأنبوبة (`Orbit / Drag Tube`)، تحكم كامل في `kVp`، `mAs`، `SID`، `OID`، الإزاحة، الميل المزدوج (`CC/ML`)، التحديد، الترشيح، الشبكة (`Grid`)، البؤرة، فحوصات متعددة (`Chest PA/AP`, `Hand PA`, `Knee AP/LAT`, `Skull AP/LAT`, `Step-Wedge`)، عارض صورة مع `W/L`، عكس، تحذير قص وتشبع، وضع العرض المزدوج (`Fixed` / `DR Auto`)، ومقارنة `A/B`.
2. **تشريح أنبوبة الأشعة (X-Ray Tube Cutaway):** مجسم مقطعي تفاعلي يحتوي على 10 أجزاء قابلة للنقر مع أنود دوّار، حزمة إلكترونات متسارعة حسب `kVp/mAs`، مبدأ البؤرة الخطية، مرشح ألمنيوم متغير السماكة، شفرات محدد متحركة، وتوضيح مرئي لتأثير الكعب الأنودي (`Heel Effect`).
3. **مختبر الفيزياء (Physics & Exposure Lab):** رسوم SVG تفاعلية حية لطيف كرامرز + خطوط التنجستن المميزة (`Kα/Kβ`) قبل/بعد الترشيح مع `HVL`، منحنيات التوهين الكتلي من **NIST DB 126** بمقياس لوغاريتمي وحواف `K`، مقياس نفاذية بير-لامبرت، قانون التربيع العكسي، ومساعد قاعدة `15%`.
4. **سيناريوهات التدريب (Guided Clinical Scenarios):** 5 حالات سريرية تدريبية متدرجة مع تقييم تلقائي من `100` وملاحظات تصحيحية ثنائية اللغة وزر تطبيق الإعدادات المثالية للمقارنة.

---

## المصادر والإلهام | Physics & Credits

- مستوحى من غرف الأشعة الافتراضية التعليمية (MedVR / medspace.VR) ومن فيزياء محاكاة بير-لامبرت متعددة الألوان في مشروع [`emartg/gvirtual-xray`](https://github.com/emartg/gvirtual-xray) (gVirtualXRay).
- معاملات التوهين الكتلي (`μ/ρ` بين `15–150 keV`) مدمجة محلياً من جداول **NIST Standard Reference Database 126** مع نقاط حواف `K` لليود والباريوم والرصاص.
- الخط العربي (`IBM Plex Sans Arabic`) مدمج محلياً ضمن حزمة التطبيق دون أي طلبات شبكة خارجية.

---

## التشغيل والتطوير | Quick Commands

> **ملاحظة Windows PowerShell:** إذا منع إعداد السياسة تشغيل `npm.ps1` استخدم `npm.cmd` و`npx.cmd` بدلاً من `npm` و`npx`.

```bash
# Install dependencies
npm install

# Run local dev server
npm run dev

# Run unit tests (Vitest)
npx vitest run

# Type-check (TypeScript strict)
npx tsc --noEmit

# Build static production bundle (dist/)
npm run build
```

Verified baseline: `5/5` test files (`42/42` tests passing), `tsc --noEmit` exit `0`, static bundle `~304 kB` gzipped JS/CSS + `~284 kB` local woff2 fonts.

---

## النشر والاستضافة | Hosting & Deployment

يبنى المشروع باستخدام مسارات نسبية (`base: './'`) إلى مجلد `dist/` بالكامل دون أي خادم خلفي.

### 1. GitHub Pages / Netlify / أي استضافة ثابتة
- ارفع محتويات مجلد `dist/` مباشرة أو اربط أمر البناء `npm run build` مع مجلد الإخراج `dist`.
- يعمل التطبيق دون إنترنت بعد أول زيارة عبر Service Worker على روابط `https://` فقط.

### 2. شبكة الصف المحلية (Classroom Wi-Fi LAN)
```bash
npm run build
npx vite preview --host 0.0.0.0 --port 4173
```
افتح العنوان المحلي الذي يظهر في الطرفية (`http://<YOUR-LAN-IP>:4173/`) من حواسيب وهواتف الطلاب على نفس الشبكة.

> **ملاحظة Service Worker:** لتجنّب أخطاء المتصفح على الشبكات المحلية غير المشفرة، يتم تسجيل `public/sw.js` تلقائياً فقط على `https:` أو `localhost` أو `127.0.0.1` ويتخطى التسجيل بصمت على `http://<LAN-IP>`.
