# ملفي على Android وiOS

تطبيق Flutter للأفراد. يدعم تسجيل الدخول عبر المتصفح، وقبول دعوة الشركة، وإضافة بنود للسجل، وتصوير المستندات أو اختيارها من المعرض، ومراجعة نتائج الاستخراج، ومشاركة بطاقة QR للطباعة أو إيقافها.

## التشغيل

استخدم Flutter وDart المتوافقين مع `pubspec.lock`. سجّل عميل OIDC عام للموبايل مع Authorization Code وPKCE. سجّل عنوان الرجوع `com.medicalportal.mobile:/oauth2redirect` واضبط المزوّد بحيث يوثّق البريد ويصدر Access Token بجمهور الـAPI. اربط قيمة `PORTAL_MFA_ACR` بحالة MFA في المزوّد. اجعل `PORTAL_API_ORIGIN` و`PORTAL_OIDC_ISSUER` عنوانَي HTTPS يمكن للجهاز الوصول إليهما.

```powershell
flutter pub get
flutter run --dart-define=PORTAL_API_ORIGIN=https://portal.example.test --dart-define=PORTAL_OIDC_ISSUER=https://identity.example.test/realms/medical --dart-define=PORTAL_OIDC_CLIENT_ID=medical-portal-mobile --dart-define=PORTAL_MFA_ACR=medical-mfa
```

استخدم `flutter analyze` و`flutter test` لمراجعة الكود واختبار اتجاه العرض وقبول مشاركة الملخص. استخدم `flutter build apk --debug` لنسخة اختبار Android. بناء iOS يحتاج macOS وXcode. إعداد توقيع نسخ العميل وعناوينه يتم وقت التسليم حسب حسابَي Android وApple المستخدمين في التوزيع.

الصور وبيانات السجل تتحمّل عند الطلب. التوكن محفوظ في Keychain أو التخزين الآمن على Android، ويتحذف من الجهاز عند تسجيل الخروج. مشاركة بطاقة الطوارئ تنتج صورة للرمز، ويجب التعامل مع النسخة المشتركة أو المطبوعة كأي وسيط يتيح ملخص الطوارئ. إلغاء البطاقة يقفل الوصول من الخادم.
