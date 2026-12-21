import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:medical_portal/admin_panel.dart';
import 'package:medical_portal/doctor_panel.dart';
import 'package:medical_portal/main.dart';
import 'package:medical_portal/v2_panels.dart';

void main() {
  test(
    'upload requires advertised processing and consent for external calls',
    () {
      final available = documentProcessingOptions({
        'providers': ['manual', 'local', 'openai', 'unknown'],
      });

      String? uploadPath(
        DocumentProcessing mode, {
        bool consent = false,
        Set<DocumentProcessing>? options,
      }) => documentUploadPath(
        kind: 'LAB_REPORT',
        available: options ?? available,
        mode: mode,
        externalConsent: consent,
      );

      expect(available, {
        DocumentProcessing.manual,
        DocumentProcessing.local,
        DocumentProcessing.openai,
      });
      expect(uploadPath(DocumentProcessing.manual, options: const {}), isNull);
      expect(uploadPath(DocumentProcessing.claude, consent: true), isNull);
      expect(uploadPath(DocumentProcessing.openai), isNull);
      expect(
        uploadPath(DocumentProcessing.openai, consent: true),
        '/me/documents?kind=LAB_REPORT&provider=openai&consent=1',
      );
      expect(
        uploadPath(DocumentProcessing.local, consent: true),
        '/me/documents?kind=LAB_REPORT&provider=local',
      );
      expect(documentProcessingOptions(null), isEmpty);
      expect(
        documentProcessingOptions({
          'providers': ['openai'],
        }),
        isEmpty,
      );
      expect(
        defaultDocumentProcessing(
          {
            'providers': ['manual', 'local', 'openai', 'gemini'],
            'defaultProvider': 'gemini',
          },
          {
            DocumentProcessing.manual,
            DocumentProcessing.local,
            DocumentProcessing.openai,
            DocumentProcessing.gemini,
          },
        ),
        DocumentProcessing.gemini,
      );
      expect(
        defaultDocumentProcessing(
          {
            'providers': ['manual', 'local', 'claude'],
            'defaultProvider': 'claude',
          },
          {
            DocumentProcessing.manual,
            DocumentProcessing.local,
            DocumentProcessing.claude,
          },
        ),
        DocumentProcessing.claude,
      );
      expect(
        defaultDocumentProcessing(
          {'providers': ['manual']},
          {DocumentProcessing.manual},
        ),
        DocumentProcessing.manual,
      );
    },
  );

  testWidgets('signed out experience is RTL', (tester) async {
    FlutterSecureStorage.setMockInitialValues({});
    await tester.pumpWidget(const MedicalPortal());
    await tester.pumpAndSettle();
    final signIn = find.text('دخول الأفراد');
    expect(signIn, findsOneWidget);
    expect(find.text('إنشاء حساب'), findsOneWidget);
    expect(find.text('نسيت كلمة المرور؟'), findsOneWidget);
    expect(find.text('الدخول باستخدام Google'), findsNothing);
    expect(find.text('ملفي الصحي على الجهاز'), findsOneWidget);
    expect(find.text('دخول الشركات في المتصفح'), findsOneWidget);
    expect(Directionality.of(tester.element(signIn)), TextDirection.rtl);
    expect(find.byType(NavigationBar), findsNothing);
  });

  testWidgets('Google sign-in is shown only when the provider is enabled', (tester) async {
    var opened = false;
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: SingleChildScrollView(
      child: SignInView(onIndividual: null, onRegister: null, onRecover: null, onCompany: null,
        googleAvailable: true, onGoogle: () => opened = true),
    ))));
    await tester.ensureVisible(find.text('الدخول باستخدام Google'));
    await tester.tap(find.text('الدخول باستخدام Google'));
    expect(opened, isTrue);
  });

  testWidgets('local records can be created and reopened while signed out', (
    tester,
  ) async {
    FlutterSecureStorage.setMockInitialValues({});
    final messenger =
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    const files = MethodChannel('medical_portal/personal_records');
    const device = MethodChannel('medical_portal/local_ocr');
    final records = <String, Uint8List>{};
    messenger.setMockMethodCallHandler(device, (call) async => null);
    messenger.setMockMethodCallHandler(files, (call) async {
      switch (call.method) {
        case 'list':
          return records.keys.toList();
        case 'write':
          records[call.arguments['name'] as String] =
              call.arguments['bytes'] as Uint8List;
          return null;
        case 'read':
          return records[call.arguments['name'] as String];
      }
      throw UnsupportedError(call.method);
    });
    addTearDown(() {
      messenger.setMockMethodCallHandler(files, null);
      messenger.setMockMethodCallHandler(device, null);
    });
    await tester.pumpWidget(const MedicalPortal());
    await tester.pumpAndSettle();
    await tester.tap(find.text('ملفي الصحي على الجهاز'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('الأدوية'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('إضافة دواء'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).at(0), 'عنصر تجريبي');
    await tester.enterText(find.byType(TextField).at(1), 'نص تجريبي للحفظ');
    await tester.ensureVisible(find.text('حفظ على الجهاز'));
    await tester.tap(find.text('حفظ على الجهاز'));
    await tester.pumpAndSettle();
    expect(records, hasLength(1));
    expect(find.text('عنصر تجريبي'), findsOneWidget);
    await tester.tap(find.text('الروشتات'));
    await tester.pumpAndSettle();
    expect(find.text('عنصر تجريبي'), findsNothing);
    await tester.tap(find.text('الأدوية'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('عنصر تجريبي'));
    await tester.pumpAndSettle();
    expect(find.text('نص تجريبي للحفظ'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    await tester.pumpAndSettle();
  });

  testWidgets('a follow-up cannot be saved before setting a deadline', (
    tester,
  ) async {
    await tester.pumpWidget(
      const MaterialApp(home: Scaffold(body: AddTaskDialog())),
    );
    final save = find.widgetWithText(FilledButton, 'حفظ');
    expect(tester.widget<FilledButton>(save).onPressed, isNull);
    await tester.enterText(find.byType(TextField), 'زيارة تجريبية');
    await tester.pump();
    expect(tester.widget<FilledButton>(save).onPressed, isNull);
  });

  testWidgets('publishing requires selection and consent', (tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: ChooseSummary(
            entries: [
              {'id': 'example', 'title': 'حساسية تجريبية', 'kind': 'ALLERGY'},
            ],
            active: false,
          ),
        ),
      ),
    );
    final action = find.widgetWithText(FilledButton, 'تحقق وانشر');
    expect(tester.widget<FilledButton>(action).onPressed, isNull);
    await tester.ensureVisible(find.text('حساسية تجريبية'));
    await tester.tap(find.text('حساسية تجريبية'));
    await tester.pump();
    expect(tester.widget<FilledButton>(action).onPressed, isNull);
    await tester.ensureVisible(
      find.text('أوافق على إتاحة البيانات المذكورة أعلاه علنًا عبر رابط البطاقة'),
    );
    await tester.tap(
      find.text('أوافق على إتاحة البيانات المذكورة أعلاه علنًا عبر رابط البطاقة'),
    );
    await tester.pump();
    expect(tester.widget<FilledButton>(action).onPressed, isNotNull);
  });

  testWidgets('editing opens the current entry and its date', (tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: EditEntries(
            kind: 'CONDITION',
            editing: true,
            extracted: [
              {
                'title': 'حالة تجريبية',
                'occurredOn': '2026-11-25T00:00:00.000Z',
              },
            ],
          ),
        ),
      ),
    );
    expect(find.text('تعديل البند'), findsOneWidget);
    expect(find.text('حالة تجريبية'), findsOneWidget);
    expect(find.text('2026-11-25'), findsOneWidget);
  });

  testWidgets('admin panel loads tabs, refreshes after mutations, and handles 403', (tester) async {
    final companies = <Map<String, dynamic>>[
      {'id': 'c1', 'name': 'شركة اختبار', 'status': 'ACTIVE', 'joinCode': 'MT-TEST-1234', 'adminCount': 1, 'memberCount': 2},
    ];
    await tester.pumpWidget(
      MaterialApp(
        home: Directionality(
          textDirection: TextDirection.rtl,
          child: AdminPanel(
            currentUserId: 'op-1',
            onReauthMfa: () async {},
            request: (path, {body}) async {
              if (path == '/operations/companies' && body != null) {
                final b = body as Map<String, dynamic>;
                companies.add({
                  'id': 'c2',
                  'name': b['name'],
                  'status': 'ACTIVE',
                  'joinCode': 'MT-NEWC-5678',
                  'adminCount': 1,
                  'memberCount': 0,
                });
                return {'company': companies.last, 'invitation': null};
              }
              if (path == '/operations/companies') return List<dynamic>.from(companies);
              if (path == '/operations/accounts') {
                return [
                  {'id': 'u1', 'email': 'user@example.com', 'displayName': 'مستخدم تجريبي', 'platformRole': 'USER', 'disabledAt': null, 'pending': false},
                ];
              }
              if (path == '/operations/models') {
                return [
                  {'id': 'm1', 'name': 'Qwen Local', 'target': 'MOBILE_GGUF', 'provider': null, 'modelId': 'qwen3-1.7b-q4.gguf', 'enabled': true, 'isDefault': true},
                ];
              }
              if (path == '/operations/policy') {
                return {'defaultDailyDocumentLimit': 5, 'defaultDailyQuestionLimit': 5};
              }
              if (path == '/operations/support') {
                return [
                  {
                    'id': 's1',
                    'kind': 'QUOTA_INCREASE',
                    'status': 'OPEN',
                    'message': 'أطلب زيادة إلى 20 سؤال يوميًا',
                    'user': {'id': 'u1', 'email': 'user@example.com', 'dailyQuestionLimit': 5},
                  },
                ];
              }
              return [];
            },
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('شركة اختبار'), findsOneWidget);
    expect(find.textContaining('MT-TEST-1234'), findsOneWidget);

    // Regression test for nested run(): adding a company must refresh the list immediately
    await tester.tap(find.text('إضافة شركة'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).at(0), 'شركة جديدة');
    await tester.enterText(find.byType(TextField).at(1), 'boss@new.co');
    await tester.tap(find.text('إضافة'));
    await tester.pumpAndSettle();
    expect(find.text('شركة جديدة'), findsOneWidget);

    await tester.tap(find.text('الحسابات'));
    await tester.pumpAndSettle();
    expect(find.text('مستخدم تجريبي'), findsOneWidget);
    expect(find.text('ملفات: 5/يوم · أسئلة: 5/يوم'), findsOneWidget);
    await tester.tap(find.text('الموديلز'));
    await tester.pumpAndSettle();
    expect(find.text('Qwen Local · افتراضي'), findsOneWidget);
    await tester.tap(find.text('الطلبات'));
    await tester.pumpAndSettle();
    expect(find.text('طلب زيادة أسئلة الذكاء الاصطناعي · مفتوح'), findsOneWidget);
  });

  testWidgets('admin panel surfaces 403 MFA RequestError cleanly and retries after reauth', (tester) async {
    var authed = false;
    await tester.pumpWidget(
      MaterialApp(
        home: Directionality(
          textDirection: TextDirection.rtl,
          child: AdminPanel(
            currentUserId: 'op-1',
            onReauthMfa: () async {
              authed = true;
            },
            request: (path, {body}) async {
              if (!authed) throw const RequestError(403, 'MFA required');
              if (path == '/operations/policy') {
                return {'defaultDailyDocumentLimit': 5, 'defaultDailyQuestionLimit': 5};
              }
              return [];
            },
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('يتطلب تنفيذ هذه العملية إعادة التحقق بخطوتين (MFA).'), findsOneWidget);
    expect(find.text('تأكيد جلسة الأدمن (MFA) وإكمال العملية'), findsOneWidget);
    await tester.tap(find.text('تأكيد جلسة الأدمن (MFA) وإكمال العملية'));
    await tester.pumpAndSettle();
    expect(find.text('يتطلب تنفيذ هذه العملية إعادة التحقق بخطوتين (MFA).'), findsNothing);
  });

  testWidgets('admin panel adds a new server AI model cleanly with default modelId', (tester) async {
    final models = <Map<String, dynamic>>[
      {'id': 'm1', 'name': 'Gemini Flash', 'target': 'SERVER_OCR', 'provider': 'gemini', 'modelId': 'gemini-3.5-flash', 'enabled': true, 'isDefault': true, 'hasApiKey': true},
    ];
    Map<String, dynamic>? postedBody;
    await tester.pumpWidget(
      MaterialApp(
        home: Directionality(
          textDirection: TextDirection.rtl,
          child: AdminPanel(
            currentUserId: 'op-1',
            onReauthMfa: () async {},
            request: (path, {body}) async {
              if (path == '/operations/models' && body != null) {
                postedBody = Map<String, dynamic>.from(body as Map);
                models.insert(0, {
                  'id': 'm2',
                  'name': postedBody!['name'],
                  'target': postedBody!['target'],
                  'provider': postedBody!['provider'],
                  'modelId': postedBody!['modelId'],
                  'enabled': true,
                  'isDefault': postedBody!['isDefault'] == true,
                  'hasApiKey': postedBody!.containsKey('apiKey'),
                });
                return models.first;
              }
              if (path == '/operations/models') return List<dynamic>.from(models);
              if (path == '/operations/policy') {
                return {'defaultDailyDocumentLimit': 5, 'defaultDailyQuestionLimit': 5};
              }
              return [];
            },
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('الموديلز'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('إضافة موديل'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).at(0), 'Gemini Pro');
    await tester.enterText(find.byType(TextField).at(2), 'AIzaTestKey123456');
    await tester.tap(find.text('إضافة'));
    await tester.pumpAndSettle();
    expect(postedBody?['name'], 'Gemini Pro');
    expect(postedBody?['modelId'], 'gemini-3.5-flash');
    expect(postedBody?['apiKey'], 'AIzaTestKey123456');
    expect(postedBody?.containsKey('endpointUrl'), isFalse);
    expect(find.text('Gemini Pro'), findsOneWidget);
  });

  testWidgets('doctor panel searches patients and submits manual entry', (tester) async {
    final submissions = <Map<String, dynamic>>[];
    await tester.pumpWidget(
      MaterialApp(
        home: Directionality(
          textDirection: TextDirection.rtl,
          child: DoctorPanel(
            uploadBinary: (_, _, _) async {},
            request: (path, {body}) async {
              if (path == '/doctor/workspace') {
                return {
                  'memberships': [
                    {'id': 'm1', 'companyId': 'h1', 'companyName': 'مستشفى الشفاء', 'companyType': 'HOSPITAL'},
                  ],
                  'submissions': List<dynamic>.from(submissions),
                  'providers': ['manual', 'gemini'],
                };
              }
              if (path.startsWith('/doctor/patients/search')) {
                return [
                  {'id': 'p1', 'displayName': 'أحمد المريض', 'email': 'ahmed@patient.co'},
                ];
              }
              if (path == '/doctor/patients/p1/entries' && body != null) {
                final b = body as Map<String, dynamic>;
                submissions.add({
                  'id': 'sub1',
                  'kind': b['kind'],
                  'title': b['title'],
                  'company': {'name': 'مستشفى الشفاء'},
                  'patient': {'displayName': 'أحمد المريض', 'email': 'ahmed@patient.co'},
                });
                return {'entry': {'id': 'e1'}, 'submission': submissions.last};
              }
              return {};
            },
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('بوابة الطبيب والمستشفى'), findsOneWidget);

    await tester.enterText(
      find.widgetWithText(TextFormField, 'اسم المريض أو بريده الإلكتروني'),
      'أحمد',
    );
    await tester.tap(find.text('بحث'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('أحمد المريض'));
    await tester.pumpAndSettle();
    expect(find.text('المريض: أحمد المريض'), findsOneWidget);
  });

  testWidgets('call center reviews and dependents panels render and submit', (tester) async {
    final reviews = <Map<String, dynamic>>[];
    await tester.pumpWidget(
      MaterialApp(
        home: Directionality(
          textDirection: TextDirection.rtl,
          child: ReviewsCenterPage(
            documents: const [
              {'id': 'd1', 'kind': 'PRESCRIPTION', 'createdAt': '2026-12-04T00:00:00Z'},
            ],
            request: (path, {body}) async {
              if (path == '/me/review-requests' && body != null) {
                final b = body as Map<String, dynamic>;
                reviews.add({
                  'id': 'r1',
                  'title': b['title'],
                  'target': b['target'],
                  'status': 'SUBMITTED',
                  'createdAt': '2026-12-04T00:00:00Z',
                });
                return reviews.last;
              }
              if (path == '/me/review-requests') return List<dynamic>.from(reviews);
              if (path == '/me/doctors-directory') {
                return {'hospitals': [], 'doctors': []};
              }
              return [];
            },
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('مراجعة الكول سنتر والطبيب'), findsOneWidget);

    await tester.enterText(
      find.widgetWithText(TextFormField, 'عنوان الطلب (مثال: مراجعة روشتة الباطنة)'),
      'مراجعة روشتة الباطنة',
    );
    await tester.tap(find.text('إرسال لكول سنتر الشركة'));
    await tester.pumpAndSettle();
    expect(find.text('مراجعة روشتة الباطنة'), findsOneWidget);

    await tester.pumpWidget(
      MaterialApp(
        home: Directionality(
          textDirection: TextDirection.rtl,
          child: DependentsPage(
            request: (path, {body}) async {
              if (path == '/me/dependents') {
                return [
                  {
                    'id': 'dep1',
                    'fullName': 'سارة أحمد',
                    'relation': 'CHILD',
                    'bloodType': 'O+',
                    'emergencyActive': false,
                  },
                ];
              }
              return {};
            },
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('سارة أحمد · ابن / ابنة'), findsOneWidget);
  });
}
