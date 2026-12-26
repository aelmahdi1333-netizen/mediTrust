import 'dart:convert';
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart'
    show TargetPlatform, defaultTargetPlatform, kDebugMode;
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_appauth/flutter_appauth.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:image_picker/image_picker.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:share_plus/share_plus.dart';
import 'package:url_launcher/url_launcher.dart';

import 'admin_panel.dart';
import 'doctor_panel.dart';
import 'local_document_experiment.dart';
import 'request_error.dart';
export 'request_error.dart';
import 'personal_record.dart';
import 'v2_panels.dart';
import 'care_components.dart';
import 'care_copy.dart';
import 'care_screens.dart';
import 'care_theme.dart';

const apiOrigin = String.fromEnvironment(
  'PORTAL_API_ORIGIN',
  defaultValue: 'https://51.21.160.175',
);
const oidcIssuer = String.fromEnvironment(
  'PORTAL_OIDC_ISSUER',
  defaultValue: 'https://lemur-0.cloud-iam.com/auth/realms/meditrust',
);
const clientId = String.fromEnvironment(
  'PORTAL_OIDC_CLIENT_ID',
  defaultValue: 'medical-portal-mobile',
);
const mfaAcr = String.fromEnvironment(
  'PORTAL_MFA_ACR',
  defaultValue: '1',
);
const redirect = 'com.medicalportal.mobile:/oauth2redirect';
const brandBlue = Color(0xff0b1f3a);
const brandBlueTint = Color(0xff38bdf8);
const localAccounts =
    kDebugMode && bool.fromEnvironment('PORTAL_LOCAL_ACCOUNTS');

bool isTrustedPortalUrl(Uri uri) =>
    uri.host.isNotEmpty &&
    uri.userInfo.isEmpty &&
    (uri.scheme == 'https' ||
        (localAccounts && uri.scheme == 'http' && uri.host == '127.0.0.1'));

const kinds = {
  'CONDITION': 'حالة مرضية',
  'ALLERGY': 'حساسية',
  'MEDICATION': 'دواء',
  'LAB_RESULT': 'نتيجة تحليل',
};
const fields = {
  'dose': 'الجرعة',
  'strength': 'التركيز',
  'form': 'الشكل الدوائي',
  'frequency': 'التكرار',
  'duration': 'المدة',
  'quantity': 'الكمية',
  'prescriber': 'الطبيب المعالج',
  'value': 'النتيجة / القيمة',
  'unit': 'الوحدة',
  'range': 'المدى المرجعي',
  'flag': 'المؤشر (طبيعي / مرتفع / منخفض)',
  'admissionDate': 'تاريخ الدخول',
  'dischargeDate': 'تاريخ الخروج',
  'procedures': 'الإجراءات الطبية',
  'dischargeMedications': 'أدوية الخروج',
  'modality': 'نوع الفحص',
  'bodyPart': 'موضع الفحص',
  'impression': 'الخلاصة / التقرير',
  'note': 'ملاحظات',
};
const detectedDocTypes = {
  'PRESCRIPTION': 'روشتة طبية',
  'LAB_REPORT': 'تقرير تحليل مخبري',
  'DISCHARGE_SUMMARY': 'ملخص خروج من المستشفى',
  'IMAGING_REPORT': 'تقرير أشعة / تصوير طبي',
  'OTHER': 'مستند طبي آخر',
};
const confidenceLabels = {
  'high': 'ثقة عالية',
  'medium': 'ثقة متوسطة',
  'low': 'تحتاج مراجعة',
};
const statuses = {
  'QUEUED': 'بانتظار المعالجة',
  'PROCESSING': 'قيد القراءة',
  'REVIEW': 'جاهز للمراجعة',
  'APPROVED': 'معتمَد',
  'REJECTED': 'مرفوض',
  'FAILED': 'تعذّرت القراءة',
};

void main() => runApp(const MedicalPortal());

class MedicalPortal extends StatelessWidget {
  const MedicalPortal({super.key});

  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'mediTrust',
    debugShowCheckedModeBanner: false,
    theme: MtTokens.buildTheme(),
    builder: (_, child) =>
        Directionality(textDirection: TextDirection.rtl, child: child!),
    home: const Home(),
  );
}



enum SignInMethod { password, registration, google }

enum DocumentProcessing {
  manual('إدخال يدوي بعد الرفع'),
  local('موديل محلي على خادم البوابة'),
  openai('OpenAI'),
  claude('Claude'),
  gemini('Google Gemini'),
  ai('الذكاء الاصطناعي');

  const DocumentProcessing(this.label);

  final String label;

  bool get external => this == openai || this == claude || this == gemini || this == ai;
}

Set<DocumentProcessing> documentProcessingOptions(Object? data) {
  final providers = data is Map ? data['providers'] : null;
  if (providers is! List) return const {};
  if (!providers.contains('manual') && !providers.contains('ai')) return const {};
  return {
    for (final mode in DocumentProcessing.values)
      if (providers.contains(mode.name)) mode,
  };
}

DocumentProcessing defaultDocumentProcessing(
  Object? data,
  Set<DocumentProcessing> available,
) {
  final rawDefault = data is Map ? data['defaultProvider'] : null;
  if (rawDefault is String && rawDefault != 'manual') {
    for (final mode in available) {
      if (mode.name == rawDefault) return mode;
    }
  }
  for (final candidate in const [
    DocumentProcessing.ai,
    DocumentProcessing.gemini,
    DocumentProcessing.openai,
    DocumentProcessing.claude,
    DocumentProcessing.local,
  ]) {
    if (available.contains(candidate)) return candidate;
  }
  return DocumentProcessing.manual;
}

String? documentUploadPath({
  required String kind,
  required Set<DocumentProcessing> available,
  required DocumentProcessing mode,
  required bool externalConsent,
}) {
  if (!available.contains(mode) || (mode.external && !externalConsent)) {
    return null;
  }
  return Uri(
    path: '/me/documents',
    queryParameters: {
      'kind': kind,
      if (mode != DocumentProcessing.ai) 'provider': mode.name,
      if (mode.external) 'consent': '1',
    },
  ).toString();
}

class PortalApi {
  static const storage = FlutterSecureStorage();
  static const auth = FlutterAppAuth();
  String? token;

  Uri uri(String path) {
    final origin = Uri.tryParse(apiOrigin);
    if (origin == null || !isTrustedPortalUrl(origin)) {
      throw const RequestError(0, 'اضبط عنوان API آمن يبدأ بـ HTTPS.');
    }
    return origin.resolve('/v1$path');
  }

  Future<void> login({
    bool fresh = false,
    SignInMethod method = SignInMethod.password,
  }) async {
    uri('/health');
    final issuer = Uri.tryParse(oidcIssuer);
    if (issuer == null || !isTrustedPortalUrl(issuer) || clientId.isEmpty) {
      throw const RequestError(0, 'اضبط مزوّد الهوية ومعرّف تطبيق الموبايل.');
    }
    final response = await auth.authorizeAndExchangeCode(
      AuthorizationTokenRequest(
        clientId,
        redirect,
        issuer: oidcIssuer,
        allowInsecureConnections: localAccounts && issuer.scheme == 'http',
        scopes: const ['openid', 'email', 'profile'],
        promptValues: [
          if (method == SignInMethod.registration) 'create' else 'login',
        ],
        additionalParameters: {
          if (fresh) ...{'acr_values': mfaAcr, 'max_age': '0'},
          if (method == SignInMethod.google) 'kc_idp_hint': 'google',
        },
      ),
    );
    final access = response.accessToken;
    if (access == null || access.isEmpty) {
      throw const RequestError(401, 'تعذّر تسجيل الدخول.');
    }
    await storage.write(key: 'medical_access', value: access);
    if (response.refreshToken != null && response.refreshToken!.isNotEmpty) {
      await storage.write(key: 'medical_refresh', value: response.refreshToken);
    }
    token = access;
  }

  Future<bool> tryRefresh() async {
    final savedRefresh = await storage.read(key: 'medical_refresh');
    if (savedRefresh == null || savedRefresh.isEmpty) return false;
    final issuer = Uri.tryParse(oidcIssuer);
    if (issuer == null || !isTrustedPortalUrl(issuer) || clientId.isEmpty) {
      return false;
    }
    try {
      final refreshed = await auth.token(
        TokenRequest(
          clientId,
          redirect,
          issuer: oidcIssuer,
          refreshToken: savedRefresh,
          allowInsecureConnections: localAccounts && issuer.scheme == 'http',
          scopes: const ['openid', 'email', 'profile'],
        ),
      );
      final nextAccess = refreshed.accessToken;
      if (nextAccess == null || nextAccess.isEmpty) return false;
      await storage.write(key: 'medical_access', value: nextAccess);
      if (refreshed.refreshToken != null &&
          refreshed.refreshToken!.isNotEmpty) {
        await storage.write(
          key: 'medical_refresh',
          value: refreshed.refreshToken,
        );
      }
      token = nextAccess;
      return true;
    } catch (_) {
      return false;
    }
  }

  Future<void> restore() async =>
      token = await storage.read(key: 'medical_access');

  Future<void> logout() async {
    token = null;
    await storage.delete(key: 'medical_access');
    await storage.delete(key: 'medical_refresh');
  }

  Future<http.Response> send(
    String path, {
    Object? body,
    String type = 'application/json',
    bool retried = false,
  }) async {
    final request = http.Request(body == null ? 'GET' : 'POST', uri(path))
      ..followRedirects = false;
    if (token case final access?) {
      request.headers['Authorization'] = 'Bearer $access';
    }
    if (body != null) {
      request.headers['Content-Type'] = type;
      request.bodyBytes = body is Uint8List
          ? body
          : utf8.encode(jsonEncode(body));
    }
    final client = http.Client();
    try {
      final response = await client
          .send(request)
          .then(http.Response.fromStream)
          .timeout(const Duration(seconds: 25));
      if (response.statusCode == 401 && !retried && token != null) {
        final ok = await tryRefresh();
        if (ok) {
          return await send(path, body: body, type: type, retried: true);
        }
      }
      if (response.statusCode < 200 || response.statusCode >= 300) {
        String? serverCode;
        String? serverMessage;
        try {
          final parsed = jsonDecode(utf8.decode(response.bodyBytes));
          if (parsed is Map) {
            if (parsed['error'] is String) {
              serverCode = parsed['error'] as String;
            }
            final rawMsg = parsed['message'];
            if (rawMsg is String && rawMsg.trim().isNotEmpty) {
              serverMessage = rawMsg.trim();
            } else if (rawMsg is List && rawMsg.isNotEmpty) {
              serverMessage = rawMsg.map((e) => e.toString()).join(' · ');
            }
          }
        } catch (_) {}
        String formatBadRequest(String? msg) {
          if (msg == null || msg.isEmpty) {
            return 'البيانات المدخلة غير صالحة. راجع الحقول وحاول مرة أخرى.';
          }
          final lower = msg.toLowerCase();
          if (lower.contains('api key must be at least 8') ||
              lower.contains('apikey must be longer')) {
            return 'مفتاح الـ API قصير جدًا (يجب أن يكون 8 أحرف على الأقل).';
          }
          if (lower.contains('model id must not contain spaces') ||
              lower.contains('modelid must match')) {
            return 'معرّف الموديل لا يجب أن يحتوي على مسافات (مثال: gemini-3.5-flash).';
          }
          if (lower.contains('valid .gguf filename')) {
            return 'اسم ملف الموبايل يجب أن ينتهي بـ .gguf بدون مسافات.';
          }
          if (lower.contains('private host ending in /api/chat')) {
            return 'رابط Ollama المحلي يجب أن يكون عنوانًا داخليًا ينتهي بـ /api/chat.';
          }
          if (lower.contains('mobile model url must use https')) {
            return 'رابط تنزيل موديل الموبايل يجب أن يبدأ بـ https://.';
          }
          if (lower.contains('invalid endpoint url')) {
            return 'صيغة الرابط غير صالحة.';
          }
          return msg;
        }
        throw RequestError(
          response.statusCode,
          switch (response.statusCode) {
            400 => formatBadRequest(serverMessage),
            401 => 'انتهت الجلسة. سجّل الدخول مرة أخرى.',
            403 => serverCode == 'GMAIL_REQUIRED'
                ? 'التسجيل يتطلب بريدًا إلكترونيًا مرتبطًا بـ Google (Gmail).'
                : serverCode == 'GUEST_PENDING_ACTIVATION'
                ? 'حسابك ما زال ضيفًا بانتظار التفعيل وربطه بشركة من الأدمن.'
                : serverCode == 'COMPANY_CODE_REQUIRED'
                ? 'يلزم إدخال كود الشركة لتفعيل حساب جديد.'
                : serverCode == 'INVALID_COMPANY_CODE'
                ? 'كود الشركة غير صحيح أو منتهي الصلاحية.'
                : 'الصلاحية غير متاحة أو تحتاج إعادة التحقق.',
            404 => path.contains('/verify-company-code')
                ? 'كود الشركة غير صحيح أو منتهي الصلاحية.'
                : 'العنصر غير متاح أو الدعوة غير صالحة.',
            409 => 'الحالة اتغيّرت. حدّث الصفحة وحاول مرة أخرى.',
            429 => path.contains('/ai-questions')
                ? 'وصلت للحد اليومي المسموح للأسئلة. يمكنك طلب الزيادة من الأدمن.'
                : path.contains('/verify-company-code')
                ? 'محاولات كثيرة. انتظر دقيقة وحاول مجددًا.'
                : 'وصلت للحد اليومي المسموح لرفع المستندات.',
            _ => serverMessage ?? 'تعذّر إتمام الطلب. راجع البيانات وحاول مرة أخرى.',
          },
          code: serverCode,
        );
      }
      return response;
    } finally {
      client.close();
    }
  }

  Future<dynamic> json(String path, {Object? body}) async =>
      jsonDecode(utf8.decode((await send(path, body: body)).bodyBytes));

  Future<Map<String, dynamic>> account({String? companyCode}) async {
    try {
      return await json('/me') as Map<String, dynamic>;
    } on RequestError catch (error) {
      if (error.status != 403) rethrow;
      final trimmed = companyCode?.trim();
      await json(
        '/individuals/register',
        body: trimmed != null && trimmed.isNotEmpty
            ? {'companyCode': trimmed}
            : {},
      );
      return await json('/me') as Map<String, dynamic>;
    }
  }
}

const activityLabels = {
  'medical.entry.created': 'إضافة بند للسجل',
  'medical.entry.edited': 'تعديل بند',
  'medical.entry.archived': 'أرشفة بند',
  'medical.entry.restored': 'استعادة بند',
  'medical.timeline.exported': 'تنزيل السجل',
  'medical.document.created': 'رفع مستند',
  'medical.document.reprocessed': 'تغيير طريقة مراجعة مستند',
  'medical.document.approved': 'اعتماد نتيجة المراجعة',
  'medical.document.rejected': 'رفض مسودة مستند',
  'medical.document.deleted': 'حذف مستند',
  'medical.document.shared': 'إرسال مستند لمستخدم',
  'medical.document.shared_accepted': 'قبول مستند مشترك',
  'doctor.document.added': 'إضافة تقرير من طبيب المستشفى',
  'doctor.entry.added': 'إضافة بند طبي من طبيب المستشفى',
  'doctor.clinic_qr.opened': 'فتح ملخص مريض عبر QR العيادة',
  'medical.clinic_qr.created': 'إنشاء بطاقة QR ثابتة للعيادة',
  'medical.clinic_qr.rotated': 'استبدال بطاقة QR الثابتة للعيادة',
  'review.submitted': 'إرسال روشتة للمراجعة (الكول سنتر / الطبيب)',
  'review.call_center.updated': 'تحديث مراجعة الكول سنتر',
  'review.doctor.responded': 'رد الطبيب على مراجعة اختيارية',
  'medical.emergency.published': 'نشر بطاقة الطوارئ',
  'medical.emergency.rotated': 'استبدال بطاقة الطوارئ',
  'medical.emergency.revoked': 'إيقاف بطاقة الطوارئ',
  'medical.emergency.scanned': 'فتح ملخص الطوارئ عبر البطاقة',
  'medical.task.created': 'إضافة متابعة',
  'medical.task.completed': 'إكمال متابعة',
  'medical.task.reopened': 'إعادة فتح متابعة',
};

class Home extends StatefulWidget {
  const Home({super.key});
  @override
  State<Home> createState() => _HomeState();
}

class _HomeState extends State<Home> {
  final api = PortalApi();
  final picker = ImagePicker();
  final qrKey = GlobalKey();
  final historySearch = TextEditingController();
  final aiQuestionInput = TextEditingController();
  List<dynamic> entries = [], documents = [];
  List<dynamic> sharedReceived = [], sharedSent = [];
  List<dynamic> aiQuestions = [];
  List<dynamic> availableAiModels = [];
  Map<String, dynamic>? aiQuota;
  Map<String, dynamic>? aiSavedConfig;
  bool usePersonalAi = false;
  bool needsCompanyCode = false;
  String companyCodeInput = '';
  String? notice;
  Map<String, dynamic>? documentQuota;
  String? aiDocumentId;
  String? aiModelId;
  List<dynamic> archivedEntries = [];
  List<dynamic> openTasks = [], completedTasks = [];
  Map<String, dynamic>? account, card;
  bool showCompleted = false;
  bool showArchived = false;
  bool showActivity = false;
  List<dynamic> activity = [];
  String timelineQuery = '', timelineKind = 'all', searchKind = 'all';
  Uint8List? pendingImage;
  String pendingMimeType = 'image/jpeg';
  int unreadNotifications = 0;
  List<dynamic> dueNowTasks = [];
  bool get canManageModels => account?['platformRole'] == 'OPERATOR';
  List<dynamic> serverMobileModels = [];
  String uploadKind = 'PRESCRIPTION';
  Set<DocumentProcessing> availableProcessing = const {};
  DocumentProcessing defaultProcessing = DocumentProcessing.manual;
  DocumentProcessing uploadProcessing = DocumentProcessing.manual;
  bool userChangedProcessing = false;
  bool showProcessingPicker = false;
  bool externalProcessingConsent = false;
  String? error, next, archivedNext;
  bool busy = false;
  bool googleAvailable = false;
  int tab = 0;

  @override
  void initState() {
    super.initState();
    run(() async {
      await api.restore();
      if (api.token != null) await refresh();
      await loadSignInOptions();
    });
  }

  @override
  void dispose() {
    historySearch.dispose();
    aiQuestionInput.dispose();
    super.dispose();
  }

  Future<void> refresh({String? companyCode}) async {
    final session = api.token;
    late final Map<String, dynamic> current;
    try {
      current = await api.account(companyCode: companyCode);
    } on RequestError catch (issue) {
      if (issue.status == 403 &&
          (issue.code == 'COMPANY_CODE_REQUIRED' ||
              issue.code == 'INVALID_COMPANY_CODE')) {
        if (mounted) {
          setState(() {
            needsCompanyCode = true;
            account = null;
            if (issue.code == 'INVALID_COMPANY_CODE') {
              error = 'كود الشركة غير صحيح أو منتهي الصلاحية.';
            }
          });
        }
        return;
      }
      rethrow;
    }
    final result = await Future.wait([
      api.json(timelinePath()),
      api.json('/me/documents'),
      api.json('/me/emergency'),
      api.json('/me/tasks'),
      loadDocumentProcessingOptions(),
      api.json('/me/ai-questions').catchError((_) => null),
      api.json('/me/shared-documents').catchError((_) => null),
      api.json('/me/notifications').catchError((_) => null),
      api.json('/me/mobile-models').catchError((_) => <dynamic>[]),
      if (showArchived) api.json(timelinePath(archived: true)),
    ]);
    if (!mounted || api.token != session) return;
    setState(() {
      needsCompanyCode = false;
      companyCodeInput = '';
      account = current;
      entries = result[0]['items'] as List;
      next = result[0]['next'] as String?;
      documents = result[1] as List;
      card = result[2] as Map<String, dynamic>;
      openTasks = result[3]['open'] as List;
      completedTasks = result[3]['completed'] as List;
      final processingInfo =
          result[4]
              as ({
                Set<DocumentProcessing> available,
                DocumentProcessing defaultMode,
              });
      availableProcessing = processingInfo.available;
      defaultProcessing = processingInfo.defaultMode;
      if (!userChangedProcessing ||
          !availableProcessing.contains(uploadProcessing)) {
        uploadProcessing = defaultProcessing;
        externalProcessingConsent = defaultProcessing.external;
        userChangedProcessing = false;
      }
      final qa = result[5];
      if (qa is Map) {
        aiQuestions = (qa['items'] as List?) ?? [];
        aiQuota = qa['quota'] as Map<String, dynamic>?;
        availableAiModels = (qa['availableModels'] as List?) ?? [];
        final cfg = qa['savedConfig'] as Map<String, dynamic>?;
        aiSavedConfig = cfg;
        usePersonalAi = cfg?['usePersonalKey'] == true &&
            cfg?['hasPersonalKey'] == true;
        final savedId = cfg?['selectedModelId'] as String?;
        if (savedId != null && availableAiModels.any((m) => m['id'] == savedId)) {
          aiModelId = savedId;
        } else if (availableAiModels.isNotEmpty &&
            !availableAiModels.any((m) => m['id'] == aiModelId)) {
          aiModelId = availableAiModels.first['id'] as String?;
        }
      }
      final sh = result[6];
      if (sh is Map) {
        sharedReceived = (sh['received'] as List?) ?? [];
        sharedSent = (sh['sent'] as List?) ?? [];
      }
      final notif = result[7];
      if (notif is Map) {
        unreadNotifications =
            ((notif['unreadCount'] as int?) ?? 0) +
            (((notif['upcomingTasks'] as List?)?.length) ?? 0);
        dueNowTasks = (notif['dueNowTasks'] as List?) ?? [];
      }
      final mobModels = result[8];
      if (mobModels is List) {
        serverMobileModels = mobModels;
      }
      if (result.length > 9) {
        archivedEntries = result[9]['items'] as List;
        archivedNext = result[9]['next'] as String?;
      }
    });
  }

  Future<({Set<DocumentProcessing> available, DocumentProcessing defaultMode})>
  loadDocumentProcessingOptions() async {
    try {
      final data = await api
          .json('/me/documents/processing-options')
          .timeout(const Duration(seconds: 5));
      if (data is Map && data['quota'] is Map) {
        documentQuota = Map<String, dynamic>.from(data['quota'] as Map);
      }
      final available = documentProcessingOptions(data);
      final defaultMode = defaultDocumentProcessing(data, available);
      return (available: available, defaultMode: defaultMode);
    } catch (_) {
      return (
        available: const <DocumentProcessing>{},
        defaultMode: DocumentProcessing.manual,
      );
    }
  }

  String? get currentUploadPath => documentUploadPath(
    kind: uploadKind,
    available: availableProcessing,
    mode: uploadProcessing,
    externalConsent: externalProcessingConsent,
  );

  void clear() {
    account = null;
    card = null;
    entries = [];
    archivedEntries = [];
    showArchived = false;
    showActivity = false;
    activity = [];
    historySearch.clear();
    timelineQuery = '';
    timelineKind = 'all';
    searchKind = 'all';
    archivedNext = null;
    documents = [];
    sharedReceived = [];
    sharedSent = [];
    aiQuestions = [];
    availableAiModels = [];
    aiQuota = null;
    aiSavedConfig = null;
    usePersonalAi = false;
    needsCompanyCode = false;
    companyCodeInput = '';
    notice = null;
    documentQuota = null;
    aiDocumentId = null;
    aiModelId = null;
    aiQuestionInput.clear();
    openTasks = [];
    completedTasks = [];
    showCompleted = false;
    PaintingBinding.instance.imageCache.clear();
    PaintingBinding.instance.imageCache.clearLiveImages();
    pendingImage = null;
    pendingMimeType = 'image/jpeg';
    unreadNotifications = 0;
    dueNowTasks = [];
    serverMobileModels = [];
    uploadKind = 'PRESCRIPTION';
    availableProcessing = const {};
    defaultProcessing = DocumentProcessing.manual;
    uploadProcessing = DocumentProcessing.manual;
    userChangedProcessing = false;
    showProcessingPicker = false;
    externalProcessingConsent = false;
    next = null;
    tab = 0;
  }

  Future<void> run(Future<void> Function() task) async {
    if (busy) return;
    setState(() {
      busy = true;
      error = null;
      notice = null;
    });
    try {
      await task();
    } on FlutterAppAuthUserCancelledException {
      /* Closing the sign-in sheet leaves the current session unchanged. */
    } on RequestError catch (issue) {
      if (issue.status == 401) {
        await api.logout();
        if (mounted) setState(clear);
      }
      if (mounted) setState(() => error = issue.message);
    } catch (_) {
      if (mounted) {
        setState(
          () => error =
              'تعذّر إتمام العملية. راجع الاتصال والأذونات وحاول مرة أخرى.',
        );
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> pick(ImageSource source) async {
    final file = await picker.pickImage(
      source: source,
      maxWidth: 2400,
      maxHeight: 2400,
      imageQuality: 90,
      requestFullMetadata: false,
    );
    if (file == null) return;
    if (await file.length() > 6 * 1024 * 1024) {
      throw const RequestError(400, 'الصورة أكبر من 6 ميجابايت.');
    }
    final bytes = await file.readAsBytes();
    if (mounted) {
      setState(() {
        pendingImage = bytes;
        pendingMimeType = 'image/jpeg';
      });
    }
  }

  Future<void> pickPdf() async {
    final bytes = await pickLocalPdf();
    if (bytes == null) return;
    if (bytes.length > 10 * 1024 * 1024) {
      throw const RequestError(400, 'حجم ملف PDF أكبر من 10 ميجابايت.');
    }
    if (mounted) {
      setState(() {
        pendingImage = bytes;
        pendingMimeType = 'application/pdf';
      });
    }
  }

  Future<void> upload() async {
    final bytes = pendingImage;
    final path = currentUploadPath;
    if (bytes == null || bytes.length < 8 || path == null) return;
    final isPng =
        bytes[0] == 137 && bytes[1] == 80 && bytes[2] == 78 && bytes[3] == 71;
    final isJpeg = bytes[0] == 255 && bytes[1] == 216;
    final isPdf =
        bytes[0] == 0x25 &&
        bytes[1] == 0x50 &&
        bytes[2] == 0x44 &&
        bytes[3] == 0x46 &&
        bytes[4] == 0x2D;
    if (!isPng && !isJpeg && !isPdf) {
      throw const RequestError(400, 'اختَر صورة JPG أو PNG أو ملف PDF.');
    }
    final contentType = isPdf
        ? 'application/pdf'
        : isPng
        ? 'image/png'
        : 'image/jpeg';
    await api.send(path, body: bytes, type: contentType);
    if (mounted) {
      setState(() {
        pendingImage = null;
        pendingMimeType = 'image/jpeg';
        uploadProcessing = defaultProcessing;
        externalProcessingConsent = defaultProcessing.external;
        userChangedProcessing = false;
        showProcessingPicker = false;
      });
    }
    await refresh();
  }

  Future<void> showEntry([Map? entry]) async {
    final result = await showDialog<List<Map<String, dynamic>>>(
      context: context,
      builder: (_) => EditEntries(
        kind: entry?['kind'] as String?,
        extracted: entry == null ? const [] : [entry],
        editing: entry != null,
      ),
    );
    if (result != null) {
      await run(() async {
        final row = result.single;
        await api.json(
          entry == null
              ? '/me/medical-entries'
              : '/me/medical-entries/${entry['id']}/edit',
          body: {
            ...row,
            if (entry != null) ...{
              'version': entry['version'],
              'details': {...entry['details'] as Map, ...row['details'] as Map},
            },
          },
        );
        await refresh();
      });
    }
  }

  String timelinePath({
    bool archived = false,
    String? after,
    String? q,
    String? kind,
  }) {
    final text = q ?? timelineQuery;
    final category = kind ?? timelineKind;
    final query = Uri(
      queryParameters: {
        if (archived) 'archived': '1',
        'after': ?after,
        if (text.isNotEmpty) 'q': text,
        if (category != 'all') 'kind': category,
      },
    ).query;
    return '/me/medical-entries?$query';
  }

  Future<void> loadTimeline({
    required bool archived,
    String? after,
    String? q,
    String? kind,
  }) async {
    final result = await api.json(
      timelinePath(archived: archived, after: after, q: q, kind: kind),
    );
    if (!mounted) return;
    final rows = result['items'] as List;
    setState(() {
      if (archived) {
        archivedEntries = after == null ? rows : [...archivedEntries, ...rows];
        archivedNext = result['next'] as String?;
      } else {
        entries = after == null ? rows : [...entries, ...rows];
        next = result['next'] as String?;
      }
      showArchived = archived;
      timelineQuery = q ?? timelineQuery;
      timelineKind = kind ?? timelineKind;
    });
  }

  Future<void> changeArchive(Map entry) async {
    final archived = entry['archivedAt'] == null;
    if (archived) {
      final confirmed = await showDialog<bool>(
        context: context,
        builder: (dialogContext) => AlertDialog(
          title: const Text('أرشفة البند'),
          content: const Text(
            'لو البند منشور في بطاقة الطوارئ، الرابط الحالي هيتوقف.',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext, false),
              child: const Text('رجوع'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(dialogContext, true),
              child: const Text('أرشفة'),
            ),
          ],
        ),
      );
      if (!mounted || confirmed != true) return;
    }
    await run(() async {
      await api.json(
        '/me/medical-entries/${entry['id']}/archive',
        body: {'version': entry['version'], 'archived': archived},
      );
      await refresh();
    });
  }

  Future<void> viewDocImage(String path) =>
      viewBinaryDocument(context, (p) => api.send(p), path);

  Future<void> openReprocessDialog(Map<String, dynamic> doc) async {
    if (availableProcessing.isEmpty) {
      await run(refresh);
    }
    if (!mounted || availableProcessing.isEmpty) return;
    final currentRaw = (doc['requestedProvider'] as String?) ?? 'manual';
    DocumentProcessing selected = currentRaw != 'manual'
        ? DocumentProcessing.manual
        : (defaultProcessing != DocumentProcessing.manual &&
                  availableProcessing.contains(defaultProcessing)
              ? defaultProcessing
              : DocumentProcessing.manual);
    bool dialogConsent = selected.external;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialog) => AlertDialog(
          title: const Text('تغيير طريقة مراجعة المستند'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  'الطريقة الحالية: ${_processingLabel(currentRaw)}',
                  style: Theme.of(ctx).textTheme.bodySmall,
                ),
                const SizedBox(height: 12),
                DropdownButtonFormField<DocumentProcessing>(
                  key: ValueKey(selected),
                  initialValue: selected,
                  isExpanded: true,
                  decoration: const InputDecoration(
                    labelText: 'اختر الطريقة الجديدة',
                  ),
                  items: [
                    for (final mode in availableProcessing)
                      DropdownMenuItem(
                        value: mode,
                        child: Text(
                          mode == defaultProcessing &&
                                  mode != DocumentProcessing.manual
                              ? '${mode.label} (افتراضي AI)'
                              : mode.label,
                        ),
                      ),
                  ],
                  onChanged: (mode) {
                    if (mode == null) return;
                    setDialog(() {
                      selected = mode;
                      dialogConsent = mode.external;
                    });
                  },
                ),
                const SizedBox(height: 8),
                if (selected == DocumentProcessing.manual)
                  const Text(
                    'سيتم تحويل المستند إلى مراجعة وإدخال يدوي فورًا.',
                  ),
                if (selected == DocumentProcessing.local)
                  const Text(
                    'تُعاد قراءة المستند على خادم البوابة المحلي دون إرسال خارجي.',
                  ),
                if (selected.external)
                  CheckboxListTile(
                    value: dialogConsent,
                    contentPadding: EdgeInsets.zero,
                    title: Text(
                      'أوافق على إعادة مراجعة المستند بواسطة ${selected.label}.',
                    ),
                    onChanged: (v) =>
                        setDialog(() => dialogConsent = v ?? false),
                  ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('إلغاء'),
            ),
            FilledButton(
              onPressed: selected.external && !dialogConsent
                  ? null
                  : () => Navigator.pop(ctx, true),
              child: Text(
                selected == DocumentProcessing.manual
                    ? 'تحويل ليدوي'
                    : 'إعادة المراجعة بالذكاء الاصطناعي',
              ),
            ),
          ],
        ),
      ),
    );
    if (ok != true) return;
    await run(() async {
      final updated =
          await api.json(
                '/me/documents/${doc['id']}/reprocess',
                body: {
                  'provider': selected.name,
                  if (selected.external) 'consent': true,
                },
              )
              as Map<String, dynamic>;
      await refresh();
      if (mounted) {
        setState(() {
          notice = selected == DocumentProcessing.manual
              ? 'تم تحويل المستند إلى المراجعة اليدوية.'
              : 'تم إرسال المستند لإعادة المراجعة عبر ${selected.label}.';
        });
      }
      if (selected == DocumentProcessing.manual && mounted) {
        await review(updated);
      }
    });
  }

  String _processingLabel(String? provider) {
    for (final mode in DocumentProcessing.values) {
      if (mode.name == provider) return mode.label;
    }
    return provider ?? 'مراجعة يدوية';
  }

  Future<void> deleteDoc(Map<String, dynamic> doc) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('حذف المستند'),
        content: const Text('هل تريد حذف هذا التقرير/الروشتة نهائيًا؟'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('إلغاء'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('حذف'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    await run(() async {
      await api.json('/me/documents/${doc['id']}/delete', body: {});
      await refresh();
      if (mounted) setState(() => notice = 'تم حذف المستند.');
    });
  }

  Future<void> openShareDialog(Map<String, dynamic> doc) async {
    String queryText = '';
    String noteText = '';
    List<dynamic> results = [];
    Map<String, dynamic>? chosen;
    bool searching = false;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialog) => AlertDialog(
          title: const Text('إرسال المستند لمستخدم'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: TextFormField(
                        initialValue: queryText,
                        onChanged: (v) => queryText = v,
                        decoration: const InputDecoration(
                          labelText: 'ابحث باسم المستخدم',
                        ),
                      ),
                    ),
                    IconButton(
                      icon: const Icon(Icons.search),
                      onPressed: searching
                          ? null
                          : () async {
                              final q = queryText.trim();
                              if (q.length < 2) return;
                              setDialog(() => searching = true);
                              try {
                                final qs = Uri(queryParameters: {'q': q}).query;
                                final rows =
                                    await api.json('/me/users/search?$qs')
                                        as List<dynamic>;
                                setDialog(() {
                                  results = rows;
                                  chosen = null;
                                });
                              } catch (_) {
                              } finally {
                                setDialog(() => searching = false);
                              }
                            },
                    ),
                  ],
                ),
                if (searching) const LinearProgressIndicator(),
                if (chosen != null)
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    title: Text('المستلم: ${chosen!['displayName']}'),
                    subtitle: Text((chosen!['emailHint'] ?? '') as String),
                    trailing: TextButton(
                      onPressed: () => setDialog(() => chosen = null),
                      child: const Text('تغيير'),
                    ),
                  )
                else
                  for (final u in results)
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      title: Text(
                        '${u['displayName']}${u['isDoctor'] == true ? ' · طبيب' : ''}',
                      ),
                      subtitle: Text((u['emailHint'] ?? '') as String),
                      onTap: () => setDialog(
                        () => chosen = Map<String, dynamic>.from(u as Map),
                      ),
                    ),
                TextFormField(
                  initialValue: noteText,
                  onChanged: (v) => noteText = v,
                  decoration: const InputDecoration(
                    labelText: 'ملاحظة (اختياري)',
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('إلغاء'),
            ),
            FilledButton(
              onPressed: chosen == null ? null : () => Navigator.pop(ctx, true),
              child: const Text('إرسال'),
            ),
          ],
        ),
      ),
    );
    if (ok != true || chosen == null) return;
    await run(() async {
      await api.json(
        '/me/documents/${doc['id']}/share',
        body: {
          'recipientUserId': chosen!['id'],
          if (noteText.trim().isNotEmpty) 'note': noteText.trim(),
        },
      );
      await refresh();
      if (mounted) setState(() => notice = 'تم إرسال المستند بنجاح.');
    });
  }

  Future<void> review(Map<String, dynamic> doc) async {
    final response = await api.send('/me/documents/${doc['id']}/image');
    if (!mounted) return;
    final isPdf =
        doc['mimeType'] == 'application/pdf' ||
        (response.headers['content-type'] ?? '').toLowerCase().contains('pdf');
    if (doc['status'] != 'REVIEW' && doc['status'] != 'FAILED') {
      if (isPdf) {
        await SharePlus.instance.share(
          ShareParams(
            files: [
              XFile.fromData(response.bodyBytes, mimeType: 'application/pdf'),
            ],
            fileNameOverrides: ['document.pdf'],
          ),
        );
        return;
      }
      await showDialog<void>(
        context: context,
        builder: (_) => Dialog(
          child: InteractiveViewer(child: Image.memory(response.bodyBytes)),
        ),
      );
      return;
    }
    final draftMap = doc['draft'] is Map ? doc['draft'] as Map : const {};
    final detected = draftMap['detectedType'] as String? ?? doc['kind'] as String?;
    final schemaVer = draftMap['schemaVersion'] as String?;
    final result = await showDialog<Map<String, dynamic>>(
      context: context,
      builder: (_) => EditEntries(
        kind: doc['kind'] == 'PRESCRIPTION' ? 'MEDICATION' : 'LAB_RESULT',
        initialDetectedType: detected,
        schemaVersion: schemaVer,
        image: response.bodyBytes,
        isPdf: isPdf,
        extracted: (draftMap['rows'] as List?) ?? [],
      ),
    );
    if (result != null) {
      final approvedRows = (result['rows'] as List?) ?? [];
      final action = approvedRows.isEmpty ? 'reject' : 'approve';
      await api.json(
        '/me/extractions/${doc['id']}/$action',
        body: {
          'version': doc['version'],
          if (approvedRows.isNotEmpty) 'rows': approvedRows,
          if (approvedRows.isNotEmpty && result['detectedType'] != null)
            'detectedType': result['detectedType'],
        },
      );
      await refresh();
    }
  }

  Future<void> publish() async {
    Map<String, dynamic>? choices;
    await run(() async {
      choices = await emergencyChoices('', null);
    });
    if (!mounted || choices == null) return;
    final current = choices!;
    final selection = await showDialog<Map<String, dynamic>>(
      context: context,
      builder: (_) => ChooseSummary(
        entries: current['items'] as List<dynamic>,
        next: current['next'] as String?,
        lookup: emergencyChoices,
        active: card?['active'] == true,
      ),
    );
    if (selection == null) return;
    await run(() async {
      await api.login(fresh: true);
      await api.json('/me/emergency', body: selection);
      await refresh();
    });
  }

  Future<Map<String, dynamic>> emergencyChoices(String q, String? after) async {
    final query = Uri(queryParameters: {'q': q, 'after': ?after}).query;
    return await api.json('/me/emergency/entries?$query')
        as Map<String, dynamic>;
  }

  Future<void> exportHistory(BuildContext anchor) async {
    final box = anchor.findRenderObject() as RenderBox?;
    final origin = box == null
        ? null
        : box.localToGlobal(Offset.zero) & box.size;
    await run(() async {
      await api.login(fresh: true);
      final history = await api.json('/me/medical-entries/export', body: {});
      if (!mounted) return;
      await SharePlus.instance.share(
        ShareParams(
          files: [
            XFile.fromData(
              Uint8List.fromList(utf8.encode(jsonEncode(history))),
              mimeType: 'application/json',
            ),
          ],
          fileNameOverrides: ['medical-history.json'],
          sharePositionOrigin: origin,
        ),
      );
    });
  }

  Future<void> openActivity() => run(() async {
    final rows = await api.json('/me/activity') as List<dynamic>;
    if (mounted) {
      setState(() {
        activity = rows;
        showActivity = true;
      });
    }
  });

  Future<void> shareQrImage({
    required GlobalKey boundaryKey,
    required String qrData,
    required String fileName,
    required BuildContext anchor,
  }) async {
    final box = anchor.findRenderObject() as RenderBox?;
    final origin = box == null
        ? null
        : box.localToGlobal(Offset.zero) & box.size;
    Uint8List? bytes;
    final boundary =
        boundaryKey.currentContext?.findRenderObject() as RenderRepaintBoundary?;
    if (boundary != null) {
      final image = await boundary.toImage(pixelRatio: 3);
      final data = await image.toByteData(format: ui.ImageByteFormat.png);
      image.dispose();
      bytes = data?.buffer.asUint8List();
    }
    if (bytes == null) {
      final painter = QrPainter(
        data: qrData,
        version: QrVersions.auto,
        gapless: true,
        eyeStyle: const QrEyeStyle(
          eyeShape: QrEyeShape.square,
          color: Color(0xFF000000),
        ),
        dataModuleStyle: const QrDataModuleStyle(
          dataModuleShape: QrDataModuleShape.square,
          color: Color(0xFF000000),
        ),
      );
      final data = await painter.toImageData(
        600,
        format: ui.ImageByteFormat.png,
      );
      bytes = data?.buffer.asUint8List();
    }
    if (bytes == null) return;
    await SharePlus.instance.share(
      ShareParams(
        files: [XFile.fromData(bytes, mimeType: 'image/png')],
        fileNameOverrides: [fileName],
        sharePositionOrigin: origin,
      ),
    );
  }

  Future<void> shareCard(BuildContext anchor) async {
    final url = card?['url'] as String?;
    if (url == null) return;
    await shareQrImage(
      boundaryKey: qrKey,
      qrData: url,
      fileName: 'medical-emergency-card.png',
      anchor: anchor,
    );
  }

  Future<void> openHealthFileQrSheet(BuildContext anchor) async {
    final url = card?['url'] as String?;
    final summary = card?['summary'] is Map
        ? Map<String, dynamic>.from(card!['summary'] as Map)
        : const <String, dynamic>{};
    final patientName =
        (summary['name'] as String?) ??
        (account?['displayName'] as String?) ??
        (account?['email'] as String?) ??
        '';
    final bloodType = summary['bloodType'] as String?;
    final dialogQrKey = GlobalKey();

    final action = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('الملف الصحي · QR Code'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (url != null) ...[
                Center(
                  child: RepaintBoundary(
                    key: dialogQrKey,
                    child: Container(
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: Colors.black12),
                      ),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Text(
                            'mediTrust · الملف الصحي',
                            style: TextStyle(
                              color: Color(0xFF163569),
                              fontWeight: FontWeight.bold,
                              fontSize: 15,
                            ),
                          ),
                          if (patientName.isNotEmpty) ...[
                            const SizedBox(height: 2),
                            Text(
                              patientName,
                              style: const TextStyle(
                                color: Colors.black87,
                                fontWeight: FontWeight.w600,
                                fontSize: 13,
                              ),
                              textAlign: TextAlign.center,
                            ),
                          ],
                          if (bloodType != null && bloodType.isNotEmpty) ...[
                            const SizedBox(height: 2),
                            Text(
                              'فصيلة الدم: \u2066$bloodType\u2069',
                              style: const TextStyle(
                                color: Color(0xFF991B1B),
                                fontWeight: FontWeight.bold,
                                fontSize: 12,
                              ),
                            ),
                          ],
                          QrImageView(
                            data: url,
                            size: 215,
                            backgroundColor: Colors.white,
                            padding: const EdgeInsets.all(14),
                          ),
                          const Text(
                            'امسح الرمز بالكاميرا لفتح الملف الصحي',
                            style: TextStyle(
                              color: Colors.black54,
                              fontSize: 11,
                            ),
                            textAlign: TextAlign.center,
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                FilledButton.icon(
                  icon: const Icon(Icons.qr_code_2),
                  onPressed: () async {
                    await shareQrImage(
                      boundaryKey: dialogQrKey,
                      qrData: url,
                      fileName: 'meditrust-health-qr.png',
                      anchor: anchor,
                    );
                  },
                  label: const Text('مشاركة / حفظ صورة QR'),
                ),
                const SizedBox(height: 6),
                OutlinedButton.icon(
                  icon: const Icon(Icons.copy),
                  onPressed: () async {
                    await Clipboard.setData(ClipboardData(text: url));
                    if (ctx.mounted) {
                      ScaffoldMessenger.of(ctx).showSnackBar(
                        const SnackBar(
                          content: Text('تم نسخ رابط الملف الصحي.'),
                        ),
                      );
                    }
                  },
                  label: const Text('نسخ رابط الملف الصحي'),
                ),
                TextButton(
                  onPressed: () => Navigator.pop(ctx, 'edit_qr'),
                  child: const Text('تعديل محتوى بطاقة QR'),
                ),
              ] else ...[
                const Text(
                  'لم يتم تفعيل كود QR لملفك الصحي بعد. اضغط بالأسفل لإنشائه ومشاركته أو حفظه كصورة QR جاهزة للمسح.',
                ),
                const SizedBox(height: 12),
                FilledButton.icon(
                  icon: const Icon(Icons.qr_code_2),
                  onPressed: () => Navigator.pop(ctx, 'create_qr'),
                  label: const Text('إنشاء كود QR للملف الصحي الآن'),
                ),
              ],
              const Divider(height: 20),
              TextButton(
                onPressed: () => Navigator.pop(ctx, 'json'),
                child: const Text('تصدير نسخة احتياطية تقنية (JSON)'),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('إغلاق'),
          ),
        ],
      ),
    );

    if (!mounted || action == null) return;
    if (action == 'create_qr' || action == 'edit_qr') {
      await publish();
      if (mounted && action == 'create_qr' && card?['url'] != null) {
        await openHealthFileQrSheet(context);
      }
    } else if (action == 'json') {
      await exportHistory(context);
    }
  }

  Future<String?> askCompanyCodeDialog() async {
    String code = '';
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('إنشاء حساب بكود الشركة'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'لإنشاء حساب جديد، أدخل كود الشركة أو كود الدعوة الخاص بك أولًا.',
              ),
              const SizedBox(height: 10),
              TextFormField(
                initialValue: code,
                onChanged: (v) => code = v,
                textDirection: TextDirection.ltr,
                decoration: const InputDecoration(
                  labelText: 'كود الشركة',
                  hintText: 'MT-XXXX-XXXX',
                ),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('إلغاء'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('التحقق والمتابعة'),
          ),
        ],
      ),
    );
    if (ok != true) return null;
    return code.trim();
  }

  Future<void> loadSignInOptions() async {
    try {
      final options = await api.json('/auth/options').timeout(const Duration(seconds: 8));
      if (mounted) setState(() => googleAvailable = options is Map && options['google'] == true);
    } catch (_) {
      if (mounted) setState(() => googleAvailable = false);
    }
  }

  Future<void> signIn(SignInMethod method) async {
    await run(() async {
      if (method == SignInMethod.registration || method == SignInMethod.google) {
        final options = await api
            .json('/auth/options')
            .timeout(const Duration(seconds: 8));
        if (method == SignInMethod.google && (options is! Map || options['google'] != true)) {
          throw const RequestError(503, 'تسجيل الدخول باستخدام Google غير متاح حاليًا.');
        }
        if (options is Map && options['selfService'] == false) {
          throw const RequestError(503, 'تواصل مع الإدارة لإنشاء حساب.');
        }
      }
      await api.login(method: method);
      await refresh();
    });
  }

  Future<void> openGuestJoinDialog() async {
    final entered = await askCompanyCodeDialog();
    if (entered == null || entered.length < 4) return;
    await run(() async {
      await api.json('/me/join-company', body: {'companyCode': entered});
      await refresh();
      if (mounted) {
        setState(() => notice = 'تم تفعيل حسابك وربطه بالشركة بنجاح.');
      }
    });
  }

  Future<void> openGuestActivationRequestDialog() async {
    String companyNote = '';
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('طلب تفعيل حساب الضيف'),
        content: SingleChildScrollView(
          child: TextFormField(
            initialValue: companyNote,
            onChanged: (v) => companyNote = v,
            decoration: const InputDecoration(
              labelText: 'اسم شركتك أو ملاحظة للأدمن',
              hintText: 'مثال: موظف في شركة …',
            ),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('إلغاء'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('إرسال للأدمن'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    await run(() async {
      final msg = companyNote.trim().isEmpty
          ? 'طلب تفعيل حساب ضيف وربطه بالشركة.'
          : 'طلب تفعيل حساب ضيف: ${companyNote.trim()}';
      await api.json('/me/support', body: {'kind': 'HELP', 'message': msg});
      if (mounted) {
        setState(() => notice = 'تم إرسال طلب التفعيل للأدمن بنجاح.');
      }
    });
  }

  Future<void> openPortal(String path) => run(() async {
    final url = api.uri('/health').resolve(path);
    if (!await launchUrl(url, mode: LaunchMode.externalApplication)) {
      throw const RequestError(0, 'تعذّر فتح البوابة في المتصفح.');
    }
  });

  List<Widget> body() {
    if (account == null && needsCompanyCode) {
      return [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  'تفعيل الحساب بكود الشركة',
                  style: Theme.of(context).textTheme.headlineSmall,
                ),
                const SizedBox(height: 8),
                const Text(
                  'لا يمكن إنشاء أو تفعيل حساب جديد بدون كود صالح من شركتك.',
                ),
                const SizedBox(height: 12),
                TextFormField(
                  initialValue: companyCodeInput,
                  onChanged: (v) => companyCodeInput = v,
                  textDirection: TextDirection.ltr,
                  decoration: const InputDecoration(
                    labelText: 'كود الشركة أو كود الدعوة',
                    hintText: 'MT-XXXX-XXXX',
                  ),
                ),
                const SizedBox(height: 12),
                FilledButton(
                  onPressed: busy
                      ? null
                      : () {
                          final trimmed = companyCodeInput.trim();
                          if (trimmed.length < 4) {
                            setState(() => error = 'أدخل كود شركة صحيحًا.');
                            return;
                          }
                          run(() => refresh(companyCode: trimmed));
                        },
                  child: const Text('تفعيل الحساب'),
                ),
                TextButton(
                  onPressed: busy
                      ? null
                      : () => run(() async {
                          await api.logout();
                          if (mounted) setState(clear);
                        }),
                  child: const Text('تسجيل الخروج'),
                ),
              ],
            ),
          ),
        ),
      ];
    }
    if (account == null) {
      return [
        SignInView(
          onIndividual: busy ? null : () => signIn(SignInMethod.password),
          onRegister: busy ? null : () => signIn(SignInMethod.registration),
          googleAvailable: googleAvailable,
          onGoogle: busy ? null : () => signIn(SignInMethod.google),
          onRecover: busy ? null : () => openPortal('/v1/auth/recover'),
          onCompany: busy ? null : () => openPortal('/login?mode=company'),
        ),
      ];
    }
    if (showActivity) {
      return [
        Text('سجل النشاط', style: Theme.of(context).textTheme.headlineMedium),
        if (activity.isEmpty) const Text('مفيش نشاط مسجّل لحد دلوقتي.'),
        for (final item in activity)
          ListTile(
            title: Text(activityLabels[item['action']] ?? 'نشاط مسجّل'),
            subtitle: Text(
              CareCopy.formatDateTime(item['createdAt'] as String?),
            ),
          ),
      ];
    }
    switch (tab) {
      case 1:
        return [
          const Text('رفع روشتة أو تحليل'),
          DropdownButtonFormField<String>(
            initialValue: uploadKind,
            items: const [
              DropdownMenuItem(value: 'PRESCRIPTION', child: Text('روشتة')),
              DropdownMenuItem(value: 'LAB_REPORT', child: Text('تحليل')),
            ],
            onChanged: busy
                ? null
                : (value) => setState(() {
                    uploadKind = value!;
                  }),
          ),
          if (availableProcessing.isEmpty) ...[
            const Text('رفع المستند متوقف لحد ما البوابة تأكّد طرق المعالجة.'),
            TextButton(
              onPressed: busy ? null : () => run(refresh),
              child: const Text('أعد تحميل طرق المعالجة'),
            ),
          ] else ...[
            if (canManageModels) ...[
              Card(
                margin: const EdgeInsets.symmetric(vertical: 8),
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  uploadProcessing == DocumentProcessing.manual
                                      ? 'طريقة المراجعة: إدخال يدوي'
                                      : 'المراجعة الافتراضية: الذكاء الاصطناعي (${uploadProcessing.label})',
                                  style: const TextStyle(
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  uploadProcessing == DocumentProcessing.manual
                                      ? 'ستقوم بإدخال ومراجعة بيانات الروشتة يدويًا بعد الرفع.'
                                      : 'تُراجع الروشتة تلقائيًا بالذكاء الاصطناعي، ويمكنك التغيير في أي وقت.',
                                  style: Theme.of(context).textTheme.bodySmall,
                                ),
                              ],
                            ),
                          ),
                          TextButton(
                            onPressed: busy
                                ? null
                                : () => setState(
                                    () => showProcessingPicker =
                                        !showProcessingPicker,
                                  ),
                            child: Text(
                              showProcessingPicker ? 'إخفاء' : 'تغيير الطريقة',
                            ),
                          ),
                        ],
                      ),
                      if (showProcessingPicker) ...[
                        const SizedBox(height: 8),
                        DropdownButtonFormField<DocumentProcessing>(
                          key: ValueKey(uploadProcessing),
                          initialValue: uploadProcessing,
                          isExpanded: true,
                          decoration: const InputDecoration(
                            labelText: 'طريقة المعالجة',
                          ),
                          items: [
                            for (final mode in availableProcessing)
                              DropdownMenuItem(
                                value: mode,
                                child: Text(
                                  mode == defaultProcessing &&
                                          mode != DocumentProcessing.manual
                                      ? '${mode.label} (افتراضي AI)'
                                      : mode.label,
                                ),
                              ),
                          ],
                          onChanged: busy
                              ? null
                              : (mode) => setState(() {
                                  uploadProcessing = mode!;
                                  userChangedProcessing = true;
                                  externalProcessingConsent = mode.external;
                                }),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
              if (uploadProcessing == DocumentProcessing.local)
                const Text(
                  'الصورة تتعالج على خادم البوابة من غير إرسالها لمزوّد خارجي. '
                  'الرفع يحتاج اتصال بالبوابة.',
                ),
            ],
            if (uploadProcessing.external)
              CheckboxListTile(
                value: externalProcessingConsent,
                onChanged: busy
                    ? null
                    : (checked) => setState(
                        () => externalProcessingConsent = checked ?? false,
                      ),
                title: Text(
                  canManageModels
                      ? 'أوافق على المراجعة الافتراضية للمستند بواسطة ${uploadProcessing.label} (ويمكنني التغيير في أي وقت).'
                      : 'أوافق على المعالجة التلقائية للمستند واستخراج البيانات.',
                ),
                contentPadding: EdgeInsets.zero,
              ),
          ],
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              OutlinedButton(
                onPressed: busy
                    ? null
                    : () => run(() => pick(ImageSource.camera)),
                child: const Text('الكاميرا'),
              ),
              OutlinedButton(
                onPressed: busy
                    ? null
                    : () => run(() => pick(ImageSource.gallery)),
                child: const Text('المعرض'),
              ),
              if (defaultTargetPlatform == TargetPlatform.android)
                OutlinedButton(
                  onPressed: busy ? null : () => run(pickPdf),
                  child: const Text('ملف PDF'),
                ),
              FilledButton(
                onPressed:
                    busy ||
                        pendingImage == null ||
                        currentUploadPath == null ||
                        (documentQuota?['aiEligible'] == false) ||
                        (documentQuota?['unlimited'] != true &&
                            ((documentQuota?['remainingToday'] as int?) ?? 1) <= 0)
                    ? null
                    : () => run(upload),
                child: const Text('رفع المستند'),
              ),
            ],
          ),
          if (documentQuota?['aiEligible'] == false)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 6),
              child: Text(
                'حسابك على العضوية الأساسية (Normal). تحليل التقارير بالذكاء الاصطناعي متاح لعضويات Gold و Diamond فقط.',
              ),
            )
          else if (documentQuota?['unlimited'] == true)
            const Text('عضوية Diamond · تحليل غير محدود بالذكاء الاصطناعي')
          else if (documentQuota != null)
            Text(
              ((documentQuota!['remainingToday'] as int?) ?? 0) <= 0
                  ? 'عضوية Gold · وصلت للحد اليومي (${documentQuota!['dailyLimit']} ملفات بتوقيت القاهرة). يتجدد رصيدك غداً.'
                  : 'عضوية Gold · المتبقي اليوم: ${documentQuota!['remainingToday']} من ${documentQuota!['dailyLimit']} ملفات',
            ),
          if (pendingImage != null)
            pendingMimeType == 'application/pdf'
                ? const Card(
                    child: ListTile(
                      leading: Icon(Icons.picture_as_pdf),
                      title: Text('تم اختيار ملف PDF جاهز للرفع'),
                    ),
                  )
                : Image.memory(pendingImage!, height: 120, fit: BoxFit.contain),
          for (final item in documents)
            Card(
              child: ListTile(
                title: Text(item['kind'] == 'PRESCRIPTION' ? 'روشتة' : 'تحليل'),
                subtitle: Text(
                  canManageModels
                      ? '${statuses[item['status']] ?? '—'} · ${item['provider'] != null && !(item['provider'] as String).contains(':') && item['provider'] != 'manual' ? item['provider'] : _processingLabel(item['requestedProvider'] as String?)}'
                      : (statuses[item['status']] ?? '—'),
                ),
                onTap: busy
                    ? null
                    : () => run(
                        () => review(Map<String, dynamic>.from(item as Map)),
                      ),
                trailing: PopupMenuButton<String>(
                  enabled: !busy,
                  onSelected: (action) {
                    final docMap = Map<String, dynamic>.from(item as Map);
                    if (action == 'review') {
                      run(() => review(docMap));
                    } else if (action == 'retry_ai') {
                      run(() async {
                        await api.json('/me/documents/${docMap['id']}/reprocess', body: {'consent': true});
                        await refresh();
                      });
                    } else if (action == 'reprocess') {
                      openReprocessDialog(docMap);
                    } else if (action == 'image') {
                      run(() => viewDocImage('/me/documents/${docMap['id']}/image'));
                    } else if (action == 'call_center') {
                      Navigator.of(context).push<void>(
                        MaterialPageRoute(
                          builder: (_) => ReviewsCenterPage(
                            request: api.json,
                            documents: documents,
                            initialDocumentId: docMap['id'] as String?,
                          ),
                        ),
                      );
                    } else if (action == 'share') {
                      openShareDialog(docMap);
                    } else if (action == 'delete') {
                      deleteDoc(docMap);
                    }
                  },
                  itemBuilder: (_) => [
                    if (item['status'] == 'REVIEW' ||
                        item['status'] == 'NEEDS_TYPE_CONFIRMATION' ||
                        item['status'] == 'NEEDS_INFO' ||
                        item['status'] == 'FAILED')
                      PopupMenuItem(
                        value: 'review',
                        child: Text(
                          item['status'] == 'FAILED'
                              ? 'إدخال يدوي'
                              : item['status'] == 'NEEDS_TYPE_CONFIRMATION'
                                  ? 'عرض وتأكيد النتيجة'
                                  : 'عرض النتيجة والمراجعة',
                        ),
                      ),
                    if (item['status'] == 'FAILED')
                      const PopupMenuItem(
                        value: 'retry_ai',
                        child: Text('إعادة التحليل بالذكاء الاصطناعي'),
                      ),
                    if (canManageModels &&
                        item['status'] != 'APPROVED' &&
                        item['status'] != 'PROCESSING')
                      const PopupMenuItem(
                        value: 'reprocess',
                        child: Text('تغيير طريقة المراجعة (AI / يدوي)'),
                      ),
                    const PopupMenuItem(
                      value: 'call_center',
                      child: Text('إرسال لمراجعة الكول سنتر / الطبيب'),
                    ),
                    PopupMenuItem(
                      value: 'image',
                      child: Text(
                        item['mimeType'] == 'application/pdf'
                            ? 'فتح ملف PDF'
                            : 'عرض الصورة',
                      ),
                    ),
                    const PopupMenuItem(value: 'share', child: Text('إرسال لمستخدم بالاسم')),
                    const PopupMenuItem(value: 'delete', child: Text('حذف المستند')),
                  ],
                ),
              ),
            ),
          OutlinedButton(
            onPressed: busy ? null : () => run(refresh),
            child: const Text('تحديث حالة المستندات'),
          ),
          if (sharedReceived.isNotEmpty || sharedSent.isNotEmpty) ...[
            const Divider(height: 24),
            Text('المستندات المشتركة', style: Theme.of(context).textTheme.titleMedium),
            for (final sh in sharedReceived)
              Card(
                child: ListTile(
                  title: Text(
                    '${sh['kind'] == 'PRESCRIPTION' ? 'روشتة' : 'تحليل'} · من ${sh['senderName']}',
                  ),
                  subtitle: Text(
                    '${sh['note'] ?? 'مستند وارد'}${sh['acceptedAt'] != null ? ' · تمت الإضافة لتقاريرك' : ''}',
                  ),
                  trailing: PopupMenuButton<String>(
                    enabled: !busy,
                    onSelected: (action) {
                      if (action == 'image') {
                        run(() => viewDocImage('/me/shared-documents/${sh['id']}/image'));
                      } else if (action == 'accept') {
                        run(() async {
                          await api.json('/me/shared-documents/${sh['id']}/accept', body: {});
                          await refresh();
                          if (mounted) setState(() => notice = 'تمت إضافة المستند إلى تقاريرك.');
                        });
                      } else if (action == 'delete') {
                        run(() async {
                          await api.json('/me/shared-documents/${sh['id']}/delete', body: {});
                          await refresh();
                        });
                      }
                    },
                    itemBuilder: (_) => [
                      const PopupMenuItem(value: 'image', child: Text('عرض الصورة')),
                      if (sh['acceptedAt'] == null)
                        const PopupMenuItem(value: 'accept', child: Text('إضافة لتقاريري')),
                      const PopupMenuItem(value: 'delete', child: Text('حذف')),
                    ],
                  ),
                ),
              ),
            for (final sh in sharedSent)
              Card(
                child: ListTile(
                  title: Text(
                    'مرسَل إلى ${sh['recipientName']} (${sh['kind'] == 'PRESCRIPTION' ? 'روشتة' : 'تحليل'})',
                  ),
                  subtitle: Text(sh['acceptedAt'] != null ? 'تم الاستلام' : 'بانتظار الاستلام'),
                  trailing: IconButton(
                    icon: const Icon(Icons.delete_outline),
                    onPressed: busy
                        ? null
                        : () => run(() async {
                            await api.json('/me/shared-documents/${sh['id']}/delete', body: {});
                            await refresh();
                          }),
                  ),
                ),
              ),
          ],
          if (canManageModels) ...[
            const Divider(height: 24),
            Text('اسأل الذكاء الاصطناعي عن تقاريرك', style: Theme.of(context).textTheme.titleMedium),
            if (aiQuota != null)
              Text(
                'المتبقي اليوم مجانًا (الموديل الرئيسي للإدارة): ${aiQuota!['remainingToday']} من ${aiQuota!['dailyLimit']} أسئلة',
              ),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                OutlinedButton.icon(
                  onPressed: busy ? null : openRequestQuotaDialog,
                  icon: const Icon(Icons.add_circle_outline),
                  label: const Text('طلب زيادة الأسئلة من الأدمن'),
                ),
                OutlinedButton.icon(
                  onPressed: busy ? null : openPersonalAiDialog,
                  icon: const Icon(Icons.vpn_key_outlined),
                  label: Text(
                    aiSavedConfig?['hasPersonalKey'] == true
                        ? 'موديلي الشخصي المحفوظ ✓'
                        : 'حفظ موديل و API Key خاص بي',
                  ),
                ),
              ],
            ),
            if (aiSavedConfig?['hasPersonalKey'] == true)
              DropdownButtonFormField<bool>(
                initialValue: usePersonalAi,
                decoration: const InputDecoration(labelText: 'وضع التشغيل'),
                items: [
                  DropdownMenuItem<bool>(
                    value: false,
                    child: Text(
                      'الموديل الرئيسي للإدارة (مجاني · متبقي ${(aiQuota?['remainingToday'] as int?) ?? 5})',
                    ),
                  ),
                  DropdownMenuItem<bool>(
                    value: true,
                    child: Text(
                      'موديلي الشخصي المحفوظ (${aiSavedConfig?['personalProvider']} · ${aiSavedConfig?['personalModelId'] ?? ''})',
                    ),
                  ),
                ],
                onChanged: busy
                    ? null
                    : (v) {
                        final nextVal = v ?? false;
                        setState(() => usePersonalAi = nextVal);
                        api.json('/me/ai-config', body: {'usePersonalKey': nextVal}).then((cfg) {
                          if (mounted && cfg is Map) {
                            setState(() => aiSavedConfig = Map<String, dynamic>.from(cfg));
                          }
                        }).catchError((_) {});
                      },
              ),
            if (!usePersonalAi && availableAiModels.isNotEmpty)
              DropdownButtonFormField<String>(
                initialValue: aiModelId,
                decoration: const InputDecoration(labelText: 'اختر الموديل الرئيسي'),
                items: [
                  for (final m in availableAiModels)
                    DropdownMenuItem<String>(
                      value: m['id'] as String,
                      child: Text('${m['name']} (${m['provider']})'),
                    ),
                ],
                onChanged: busy
                    ? null
                    : (v) {
                        setState(() => aiModelId = v);
                        if (v != null) {
                          api.json('/me/ai-config', body: {'selectedModelId': v}).catchError((_) {});
                        }
                      },
              ),
            if (documents.isNotEmpty)
              DropdownButtonFormField<String?>(
                initialValue: documents.any((d) => d['id'] == aiDocumentId) ? aiDocumentId : null,
                decoration: const InputDecoration(labelText: 'اختر التقرير (اختياري)'),
                items: [
                  const DropdownMenuItem<String?>(value: null, child: Text('كل تقاريري المرفوعة')),
                  for (final d in documents)
                    DropdownMenuItem<String?>(
                      value: d['id'] as String,
                      child: Text('${d['kind'] == 'PRESCRIPTION' ? 'روشتة' : 'تحليل'} · ${statuses[d['status']] ?? ''}'),
                    ),
                ],
                onChanged: busy ? null : (v) => setState(() => aiDocumentId = v),
              ),
            TextField(
              controller: aiQuestionInput,
              minLines: 2,
              maxLines: 4,
              decoration: const InputDecoration(
                labelText: 'سؤالك عن التقرير',
                hintText: 'مثال: اشرح لي نتائج التحليل بشكل مبسط',
              ),
            ),
            FilledButton.tonalIcon(
              onPressed: busy ||
                      documents.isEmpty ||
                      (!usePersonalAi && ((aiQuota?['remainingToday'] as int?) ?? 5) <= 0)
                  ? null
                  : () => run(askGemini),
              icon: const Icon(Icons.auto_awesome_outlined),
              label: Text(
                usePersonalAi ? 'اسأل موديلي المحفوظ' : 'اسأل الذكاء الاصطناعي',
              ),
            ),
            for (final qa in aiQuestions)
              Card(
                child: ListTile(
                  title: Text((qa['question'] ?? '') as String),
                  subtitle: Text('${qa['answer'] ?? ''}\n(${qa['model'] ?? 'gemini'})'),
                ),
              ),
          ],
        ];
      case 2:
        final url = card?['url'] as String?;
        return [
          const Text(
            'أي شخص معاه نسخة من البطاقة يقدر يفتح الملخص اللي اخترته.',
          ),
          if (url != null) ...[
            Center(
              child: RepaintBoundary(
                key: qrKey,
                child: ColoredBox(
                  color: Colors.white,
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Padding(
                        padding: EdgeInsets.all(8),
                        child: Text(
                          'mediTrust · بطاقة طوارئ',
                          style: TextStyle(color: Colors.black),
                        ),
                      ),
                      QrImageView(
                        data: url,
                        size: 230,
                        backgroundColor: Colors.white,
                        padding: const EdgeInsets.all(20),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            Builder(
              builder: (anchor) => OutlinedButton(
                onPressed: busy ? null : () => run(() => shareCard(anchor)),
                child: const Text('مشاركة البطاقة للطباعة'),
              ),
            ),
            if (card?['summary'] is Map)
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if ((card!['summary'] as Map)['name'] != null)
                        Text(
                          'الاسم: ${(card!['summary'] as Map)['name']}',
                          style: const TextStyle(fontWeight: FontWeight.bold),
                        ),
                      if ((card!['summary'] as Map)['bloodType'] != null)
                        Text(
                          'فصيلة الدم: \u2066${(card!['summary'] as Map)['bloodType']}\u2069',
                        ),
                      if ((card!['summary'] as Map)['emergencyContact'] != null)
                        Text(
                          'رقم الطوارئ: ${(card!['summary'] as Map)['emergencyContact']}',
                        ),
                      Text(
                        'البنود المشاركة: ${(((card!['summary'] as Map)['entries'] as List?)?.length) ?? 0}',
                      ),
                      if (card?['lastOpenedAt'] != null)
                        Text(
                          'آخر فتح للبطاقة: ${card!['lastOpenedAt'].toString().split('T').first} (${card!['openedCount'] ?? 1} مرة)',
                        )
                      else
                        const Text('لم يتم فتح البطاقة عبر الرابط العام بعد.'),
                    ],
                  ),
                ),
              ),
            OutlinedButton(
              onPressed: busy
                  ? null
                  : () async {
                      final confirmed = await showDialog<bool>(
                        context: context,
                        builder: (dialog) => AlertDialog(
                          title: const Text('إيقاف المشاركة؟'),
                          content: const Text(
                            'النسخ المطبوعة من الكود الحالي هتتوقف.',
                          ),
                          actions: [
                            TextButton(
                              onPressed: () => Navigator.pop(dialog, false),
                              child: const Text('رجوع'),
                            ),
                            FilledButton(
                              onPressed: () => Navigator.pop(dialog, true),
                              child: const Text('إيقاف'),
                            ),
                          ],
                        ),
                      );
                      if (confirmed == true) {
                        await run(() async {
                          await api.json('/me/emergency/revoke', body: {});
                          await refresh();
                        });
                      }
                    },
              child: const Text('إيقاف المشاركة'),
            ),
          ],
          FilledButton(
            onPressed: busy ? null : publish,
            child: Text(
              url == null ? 'اختيار ملخص الطوارئ' : 'تعديل أو استبدال البطاقة',
            ),
          ),
          const Divider(height: 24),
          ClinicQrSection(request: api.json),
        ];
      case 3:
        return [
          Text(
            account!['membership'] == null
                ? 'تقدر تنضم لشركة باستخدام كود الدعوة.'
                : 'عضوية نشطة في ${account!['membership']['company']?['portalLabel'] ?? account!['membership']['company']?['name'] ?? 'شركتك'}.',
          ),
          if (account!['membership'] != null)
            OutlinedButton.icon(
              onPressed: () => setState(() => tab = 2),
              icon: const Icon(Icons.qr_code),
              label: const Text('بطاقتي · QR'),
            ),
          FilledButton(
            onPressed: busy
                ? null
                : () async {
                    final code = await showDialog<String>(
                      context: context,
                      builder: (_) => const InvitationDialog(),
                    );
                    if (code != null) {
                      await run(() async {
                        await api.json(
                          '/invitations/accept',
                          body: {'token': code},
                        );
                        await refresh();
                      });
                    }
                  },
            child: const Text('قبول دعوة'),
          ),
        ];
      default:
        if (tab == 4) return taskBody();
        final timeline = showArchived ? archivedEntries : entries;
        final cursor = showArchived ? archivedNext : next;
        return [
          Text('ملفك الطبي', style: Theme.of(context).textTheme.headlineMedium),
          CareHomeCard(
            api: CareApi(origin: apiOrigin, token: api.token, getToken: () => api.token, onRefresh: api.tryRefresh),
            onOpenAppointments: () => setState(() => tab = 4),
            onOpenDocuments: () => setState(() => tab = 1),
            onOpenProviders: () => Navigator.of(context).push<void>(
              MaterialPageRoute(
                builder: (_) => ProvidersScreen(
                  api: CareApi(origin: apiOrigin, token: api.token, getToken: () => api.token, onRefresh: api.tryRefresh),
                  activated: account?['activatedAt'] != null &&
                      account?['isGuest'] != true,
                ),
              ),
            ),
            onOpenSpecialties: () => Navigator.of(context).push<void>(
              MaterialPageRoute(
                builder: (_) => SpecialtiesScreen(
                  api: CareApi(origin: apiOrigin, token: api.token, getToken: () => api.token, onRefresh: api.tryRefresh),
                  activated: account?['activatedAt'] != null &&
                      account?['isGuest'] != true,
                ),
              ),
            ),
            onOpenDoctors: () => Navigator.of(context).push<void>(
              MaterialPageRoute(
                builder: (_) => BookingFlowFacilitiesScreen(
                  api: CareApi(origin: apiOrigin, token: api.token, getToken: () => api.token, onRefresh: api.tryRefresh),
                  activated: account?['activatedAt'] != null &&
                      account?['isGuest'] != true,
                ),
              ),
            ),
          ),
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              ActionChip(
                label: Text('المستندات · ${documents.length}'),
                onPressed: () => setState(() => tab = 1),
              ),
              ActionChip(
                label: Text('المتابعات · ${openTasks.length}'),
                onPressed: () => setState(() => tab = 4),
              ),
              ActionChip(
                avatar: const Icon(Icons.headset_mic_outlined, size: 18),
                label: const Text('مراجعة الكول سنتر والطبيب'),
                onPressed: () => Navigator.of(context).push<void>(
                  MaterialPageRoute(
                    builder: (_) => ReviewsCenterPage(
                      request: api.json,
                      documents: documents,
                    ),
                  ),
                ),
              ),
              ActionChip(
                avatar: const Icon(Icons.show_chart, size: 18),
                label: const Text('تحليل النتائج والتعارضات'),
                onPressed: () => Navigator.of(context).push<void>(
                  MaterialPageRoute(
                    builder: (_) =>
                        LabTrendsAndInteractionsPage(request: api.json),
                  ),
                ),
              ),
              ActionChip(
                avatar: const Icon(Icons.family_restroom_outlined, size: 18),
                label: const Text('ملفات العائلة'),
                onPressed: () => Navigator.of(context).push<void>(
                  MaterialPageRoute(
                    builder: (_) => DependentsPage(request: api.json),
                  ),
                ),
              ),
              ActionChip(
                avatar: const Icon(Icons.summarize_outlined, size: 18),
                label: const Text('مشاركة التقرير الطبي'),
                onPressed: busy
                    ? null
                    : () => run(() => shareMedicalSummaryReport(api.json)),
              ),
              if (canManageModels &&
                  defaultTargetPlatform == TargetPlatform.android &&
                  serverMobileModels.isNotEmpty)
                ActionChip(
                  avatar: const Icon(Icons.memory, size: 18),
                  label: Text('موديلات الجهاز (${serverMobileModels.length})'),
                  onPressed: () async {
                    final inspected = await inspectInstalledMobileModels(
                      serverMobileModels,
                    );
                    if (!mounted) return;
                    await showDialog<void>(
                      context: context,
                      builder: (ctx) => AlertDialog(
                        title: const Text('موديلات الجهاز المحلية (GGUF)'),
                        content: SingleChildScrollView(
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              for (final m in inspected)
                                ListTile(
                                  contentPadding: EdgeInsets.zero,
                                  title: Text(
                                    '${m['name']}${m['isDefault'] == true ? ' · افتراضي' : ''}',
                                  ),
                                  subtitle: Text(
                                    '${m['modelId']}\n${m['installed'] == true ? (m['sizeMatches'] == true ? 'مثبّت ومطابق ✓' : 'مثبّت (حجم مختلف)') : 'غير محمّل على الجهاز'}',
                                  ),
                                ),
                            ],
                          ),
                        ),
                        actions: [
                          TextButton(
                            onPressed: () => Navigator.pop(ctx),
                            child: const Text('إغلاق'),
                          ),
                        ],
                      ),
                    );
                  },
                ),
            ],
          ),
          SegmentedButton<bool>(
            segments: const [
              ButtonSegment(value: false, label: Text('السجل الحالي')),
              ButtonSegment(value: true, label: Text('الأرشيف')),
            ],
            selected: {showArchived},
            onSelectionChanged: busy
                ? null
                : (value) => run(() => loadTimeline(archived: value.single)),
          ),
          TextField(
            controller: historySearch,
            maxLength: 120,
            textInputAction: TextInputAction.search,
            onSubmitted: busy
                ? null
                : (value) => run(
                    () => loadTimeline(
                      archived: showArchived,
                      q: value.trim(),
                      kind: searchKind,
                    ),
                  ),
            decoration: const InputDecoration(labelText: 'ابحث في السجل الطبي'),
          ),
          DropdownButtonFormField<String>(
            initialValue: searchKind,
            decoration: const InputDecoration(labelText: 'نوع البند'),
            items: [
              const DropdownMenuItem(value: 'all', child: Text('كل الأنواع')),
              for (final entry in kinds.entries)
                DropdownMenuItem(value: entry.key, child: Text(entry.value)),
            ],
            onChanged: busy
                ? null
                : (value) => setState(() => searchKind = value!),
          ),
          OutlinedButton(
            onPressed: busy
                ? null
                : () => run(
                    () => loadTimeline(
                      archived: showArchived,
                      q: historySearch.text.trim(),
                      kind: searchKind,
                    ),
                  ),
            child: const Text('بحث'),
          ),
          Builder(
            builder: (anchor) => OutlinedButton.icon(
              icon: const Icon(Icons.qr_code_2),
              onPressed: busy ? null : () => openHealthFileQrSheet(anchor),
              label: const Text('تنزيل الملف الصحي (QR)'),
            ),
          ),
          if (!showArchived)
            FilledButton(
              onPressed: busy ? null : showEntry,
              child: const Text('إضافة للسجل'),
            ),
          if (timeline.isEmpty)
            Text(
              showArchived ? 'الأرشيف فاضي.' : 'لسه ما أضفتش أي بنود للسجل.',
            ),
          for (final item in timeline)
            Card(
              child: ListTile(
                title: Text(item['title'] as String),
                subtitle: Text(
                  [
                    kinds[item['kind']],
                    (item['occurredOn'] ?? item['createdAt'])
                        .toString()
                        .split('T')
                        .first,
                    for (final field in (item['details'] as Map).entries)
                      if (field.value != null)
                        '${fields[field.key]} ${field.value}',
                  ].whereType<String>().join(' · '),
                ),
                trailing: PopupMenuButton<String>(
                  enabled: !busy,
                  onSelected: (action) => action == 'edit'
                      ? showEntry(item as Map)
                      : changeArchive(item as Map),
                  itemBuilder: (_) => [
                    if (!showArchived)
                      const PopupMenuItem(value: 'edit', child: Text('تعديل')),
                    PopupMenuItem(
                      value: 'archive',
                      child: Text(showArchived ? 'استعادة' : 'أرشفة'),
                    ),
                  ],
                ),
              ),
            ),
          if (cursor != null)
            OutlinedButton(
              onPressed: busy
                  ? null
                  : () => run(
                      () => loadTimeline(archived: showArchived, after: cursor),
                    ),
              child: const Text('عرض المزيد'),
            ),
        ];
    }
  }

  List<Widget> taskBody() {
    final rows = showCompleted ? completedTasks : openTasks;
    return [
      AppointmentsSection(api: CareApi(origin: apiOrigin, token: api.token, getToken: () => api.token, onRefresh: api.tryRefresh)),
      const SizedBox(height: 16),
      Text(
        'المواعيد وتنبيهات الأدوية',
        style: Theme.of(context).textTheme.headlineMedium,
      ),
      Wrap(
        spacing: 8,
        runSpacing: 8,
        children: [
          FilledButton.icon(
            onPressed: busy ? null : addMedicationReminder,
            icon: const Icon(Icons.medication_outlined),
            label: const Text('جدولة تنبيه دواء'),
          ),
          OutlinedButton(
            onPressed: busy ? null : addTask,
            child: const Text('إضافة متابعة عامة'),
          ),
        ],
      ),
      SegmentedButton<bool>(
        segments: const [
          ButtonSegment(value: false, label: Text('مفتوحة')),
          ButtonSegment(value: true, label: Text('مكتملة')),
        ],
        selected: {showCompleted},
        onSelectionChanged: (value) =>
            setState(() => showCompleted = value.single),
      ),
      if (rows.isEmpty) const Text('لا توجد متابعات في هذه الحالة.'),
      for (final task in rows)
        Card(
          child: ListTile(
            title: Text(task['title'] as String),
            subtitle: Text(
              CareCopy.formatDateTime(task['dueAt'] as String?),
            ),
            trailing: TextButton(
              onPressed: busy
                  ? null
                  : () => run(() async {
                      await api.json(
                        '/me/tasks/${task['id']}/state',
                        body: {'completed': task['completedAt'] == null},
                      );
                      await refresh();
                    }),
              child: Text(task['completedAt'] == null ? 'تمت' : 'إعادة الفتح'),
            ),
          ),
        ),
    ];
  }

  Future<void> addTask() async {
    final task = await showDialog<Map<String, String>>(
      context: context,
      builder: (_) => const AddTaskDialog(),
    );
    if (task != null) {
      await run(() async {
        await api.json('/me/tasks', body: task);
        await refresh();
      });
    }
  }

  Future<void> openPersonalAiDialog() async {
    const defaults = {
      'gemini': 'gemini-3.5-flash',
      'openai': 'gpt-4o-mini',
      'claude': 'claude-sonnet-4-5',
    };
    String provider =
        (aiSavedConfig?['personalProvider'] as String?) ?? 'gemini';
    String modelId =
        (aiSavedConfig?['personalModelId'] as String?) ??
        defaults[provider] ??
        'gemini-3.5-flash';
    String keyText = '';
    final hasSaved = aiSavedConfig?['hasPersonalKey'] == true;
    final action = await showDialog<String>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialog) => AlertDialog(
          title: const Text('موديلي الشخصي (محفوظ ومشفّر)'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                DropdownButtonFormField<String>(
                  initialValue: provider,
                  decoration: const InputDecoration(labelText: 'المزوّد'),
                  items: const [
                    DropdownMenuItem(value: 'gemini', child: Text('Google Gemini')),
                    DropdownMenuItem(value: 'openai', child: Text('ChatGPT (OpenAI)')),
                    DropdownMenuItem(value: 'claude', child: Text('Claude (Anthropic)')),
                  ],
                  onChanged: (v) => setDialog(() {
                    provider = v ?? 'gemini';
                    modelId = defaults[provider] ?? '';
                  }),
                ),
                TextFormField(
                  key: ValueKey('pm-$provider'),
                  initialValue: modelId,
                  onChanged: (v) => modelId = v,
                  textDirection: TextDirection.ltr,
                  decoration: const InputDecoration(labelText: 'Model ID'),
                ),
                TextFormField(
                  initialValue: keyText,
                  onChanged: (v) => keyText = v,
                  obscureText: true,
                  textDirection: TextDirection.ltr,
                  decoration: InputDecoration(
                    labelText: hasSaved
                        ? 'API Key جديد (فارغ للإبقاء على المحفوظ)'
                        : 'API Key (يُحفظ مشفّرًا لحسابك)',
                  ),
                ),
              ],
            ),
          ),
          actions: [
            if (hasSaved)
              TextButton(
                onPressed: () => Navigator.pop(ctx, 'clear'),
                child: const Text('حذف المفتاح'),
              ),
            TextButton(
              onPressed: () => Navigator.pop(ctx, 'cancel'),
              child: const Text('إلغاء'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, 'save'),
              child: const Text('حفظ وتشفير'),
            ),
          ],
        ),
      ),
    );
    if (action == 'clear') {
      await run(() async {
        final cfg = await api.json(
          '/me/ai-config',
          body: {'clearApiKey': true, 'usePersonalKey': false},
        ) as Map<String, dynamic>;
        if (mounted) {
          setState(() {
            aiSavedConfig = cfg;
            usePersonalAi = false;
            notice = 'تم حذف المفتاح الشخصي والعودة لموديل الإدارة الرئيسي.';
          });
        }
      });
      return;
    }
    if (action != 'save') return;
    if (!hasSaved && keyText.trim().length < 8) {
      if (mounted) setState(() => error = 'أدخل API Key صالحًا.');
      return;
    }
    await run(() async {
      final cfg = await api.json(
        '/me/ai-config',
        body: {
          'personalProvider': provider,
          'personalModelId': modelId.trim().isNotEmpty
              ? modelId.trim()
              : (defaults[provider] ?? 'gemini-3.5-flash'),
          if (keyText.trim().isNotEmpty) 'apiKey': keyText.trim(),
          'usePersonalKey': true,
        },
      ) as Map<String, dynamic>;
      if (mounted) {
        setState(() {
          aiSavedConfig = cfg;
          usePersonalAi = cfg['usePersonalKey'] == true;
          notice = 'تم حفظ الموديل وتشفير الـ API Key في قاعدة البيانات لحسابك.';
        });
      }
    });
  }

  Future<void> openRequestQuotaDialog() async {
    String requested = '20';
    String noteText = '';
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialog) => AlertDialog(
          title: const Text('طلب زيادة الأسئلة من الأدمن'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                DropdownButtonFormField<String>(
                  initialValue: requested,
                  decoration: const InputDecoration(labelText: 'العدد اليومي المطلوب'),
                  items: const [
                    DropdownMenuItem(value: '10', child: Text('10 أسئلة / يوم')),
                    DropdownMenuItem(value: '20', child: Text('20 سؤال / يوم')),
                    DropdownMenuItem(value: '50', child: Text('50 سؤال / يوم')),
                    DropdownMenuItem(value: '100', child: Text('100 سؤال / يوم')),
                  ],
                  onChanged: (v) => setDialog(() => requested = v ?? '20'),
                ),
                TextFormField(
                  initialValue: noteText,
                  onChanged: (v) => noteText = v,
                  maxLines: 2,
                  decoration: const InputDecoration(
                    labelText: 'ملاحظة للإدارة (اختياري)',
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('إلغاء'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('إرسال الطلب'),
            ),
          ],
        ),
      ),
    );
    if (ok != true) return;
    await run(() async {
      final msg =
          'أطلب زيادة الحد اليومي لأسئلة الذكاء الاصطناعي إلى $requested سؤال/يوم.${noteText.trim().isNotEmpty ? ' ملاحظة: ${noteText.trim()}' : ''}';
      await api.json(
        '/me/support',
        body: {'kind': 'QUOTA_INCREASE', 'message': msg},
      );
      if (mounted) {
        setState(() => notice = 'تم إرسال طلب زيادة الأسئلة للأدمن بنجاح.');
      }
    });
  }

  Future<void> askGemini() async {
    final text = aiQuestionInput.text.trim();
    if (text.length < 2) return;
    final usingPersonal = usePersonalAi && aiSavedConfig?['hasPersonalKey'] == true;
    final res = await api.json('/me/ai-questions', body: {
      'question': text,
      'documentId': ?aiDocumentId,
      if (!usingPersonal) 'aiModelId': ?aiModelId,
      'usePersonalKey': usingPersonal,
    }) as Map<String, dynamic>;
    if (!mounted) return;
    setState(() {
      aiQuestionInput.clear();
      aiQuestions = [res['item'], ...aiQuestions];
      aiQuota = res['quota'] as Map<String, dynamic>?;
    });
  }

  Future<void> addMedicationReminder() async {
    final medCtrl = TextEditingController();
    final doseCtrl = TextEditingController();
    DateTime startAt = DateTime.now().add(const Duration(minutes: 15));
    int intervalHours = 12;
    int days = 3;
    final payload = await showDialog<Map<String, dynamic>>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: const Text('💊 جدولة تنبيه دواء'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                TextField(
                  controller: medCtrl,
                  decoration: const InputDecoration(labelText: 'اسم الدواء'),
                ),
                TextField(
                  controller: doseCtrl,
                  decoration: const InputDecoration(labelText: 'الجرعة (اختياري)'),
                ),
                const SizedBox(height: 8),
                OutlinedButton(
                  onPressed: () async {
                    final date = await showDatePicker(
                      context: ctx,
                      initialDate: startAt,
                      firstDate: DateTime.now().subtract(const Duration(days: 1)),
                      lastDate: DateTime.now().add(const Duration(days: 365)),
                    );
                    if (date == null || !ctx.mounted) return;
                    final time = await showTimePicker(
                      context: ctx,
                      initialTime: TimeOfDay.fromDateTime(startAt),
                    );
                    if (time == null) return;
                    setLocal(() {
                      startAt = DateTime(
                        date.year,
                        date.month,
                        date.day,
                        time.hour,
                        time.minute,
                      );
                    });
                  },
                  child: Text(
                    'أول جرعة: ${startAt.toString().substring(0, 16)}',
                  ),
                ),
                const SizedBox(height: 8),
                DropdownButtonFormField<int>(
                  initialValue: intervalHours,
                  decoration: const InputDecoration(labelText: 'التكرار'),
                  items: const [
                    DropdownMenuItem(value: 0, child: Text('مرة واحدة فقط')),
                    DropdownMenuItem(value: 6, child: Text('كل 6 ساعات')),
                    DropdownMenuItem(value: 8, child: Text('كل 8 ساعات')),
                    DropdownMenuItem(value: 12, child: Text('كل 12 ساعة')),
                    DropdownMenuItem(value: 24, child: Text('مرة يوميًا')),
                  ],
                  onChanged: (v) => setLocal(() => intervalHours = v ?? 12),
                ),
                if (intervalHours != 0)
                  DropdownButtonFormField<int>(
                    initialValue: days,
                    decoration: const InputDecoration(labelText: 'المدة (أيام)'),
                    items: [1, 2, 3, 5, 7, 10, 14]
                        .map((d) => DropdownMenuItem(value: d, child: Text('$d أيام')))
                        .toList(),
                    onChanged: (v) => setLocal(() => days = v ?? 3),
                  ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('إلغاء'),
            ),
            FilledButton(
              onPressed: () {
                if (medCtrl.text.trim().isEmpty) return;
                Navigator.pop(ctx, {
                  'medicationName': medCtrl.text.trim(),
                  if (doseCtrl.text.trim().isNotEmpty)
                    'dose': doseCtrl.text.trim(),
                  'startAt': startAt.toUtc().toIso8601String(),
                  'intervalHours': intervalHours,
                  'days': days,
                });
              },
              child: const Text('تفعيل التنبيه'),
            ),
          ],
        ),
      ),
    );
    medCtrl.dispose();
    doseCtrl.dispose();
    if (payload == null) return;
    await run(() async {
      await api.json('/me/medication-reminders', body: payload);
      await refresh();
    });
  }

  void _navigateFromNotification(String? target) {
    if (target == null || !mounted) return;
    switch (target) {
      case 'documents':
        setState(() => tab = 1);
      case 'emergency':
        setState(() => tab = 2);
      case 'membership':
        setState(() => tab = 3);
      case 'tasks':
        setState(() => tab = 4);
      case 'reviews':
        Navigator.of(context).push<void>(
          MaterialPageRoute(
            builder: (_) =>
                ReviewsCenterPage(request: api.json, documents: documents),
          ),
        );
      case 'overview':
      case 'timeline':
      default:
        setState(() => tab = 0);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: account == null
        ? null
        : AppBar(
            title: Row(
              children: [
                const MtKhaitBrandMark(size: 30),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    account?['name'] as String? ?? 'mediTrust',
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              ],
            ),
            actions: [
              IconButton(
                tooltip: 'الإشعارات',
                onPressed: busy
                    ? null
                    : () async {
                        final target = await Navigator.of(context).push<String>(
                          MaterialPageRoute(
                            builder: (_) =>
                                NotificationsPage(request: api.json),
                          ),
                        );
                        if (!mounted) return;
                        _navigateFromNotification(target);
                        run(refresh);
                      },
                icon: Badge(
                  isLabelVisible: unreadNotifications > 0,
                  label: Text('$unreadNotifications'),
                  child: const Icon(Icons.notifications_outlined),
                ),
              ),
              if (account?['isGuest'] == true)
            Card(
              color: const Color(0xffedf3fc),
              margin: const EdgeInsets.only(bottom: 10),
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Text(
                      'حساب ضيف (Gmail) · بانتظار التفعيل من الأدمن',
                      style: TextStyle(
                        fontWeight: FontWeight.bold,
                        color: brandBlue,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'أنت مسجّل كضيف بحساب ${account?['email'] ?? ''}. سيصلك إشعار ورسالة Gmail فور قيام الأدمن بتفعيل حسابك وربطك بشركتك.',
                    ),
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 8,
                      runSpacing: 6,
                      children: [
                        FilledButton.tonal(
                          onPressed: busy ? null : openGuestJoinDialog,
                          child: const Text('لدي كود شركة'),
                        ),
                        OutlinedButton(
                          onPressed: busy
                              ? null
                              : openGuestActivationRequestDialog,
                          child: const Text('إرسال طلب تفعيل للأدمن'),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          if (account?['platformRole'] == 'OPERATOR')
                IconButton(
                  tooltip: 'لوحة الأدمن',
                  onPressed: busy
                      ? null
                      : () => Navigator.of(context).push<void>(
                          MaterialPageRoute(
                            builder: (_) => AdminPanel(
                              request: api.json,
                              currentUserId: account?['id'] as String? ?? '',
                              onReauthMfa: () => api.login(fresh: true),
                              fetchRaw: (p) => api.send(p),
                            ),
                          ),
                        ),
                  icon: const Icon(Icons.admin_panel_settings_outlined),
                ),
              PopupMenuButton<String>(
                tooltip: 'الحساب والدعم',
                enabled: !busy,
                onSelected: (page) {
                  if (page == 'activity') {
                    openActivity();
                  } else if (page == 'account') {
                    openPortal('/login?page=account');
                  } else {
                    openPortal('/$page');
                  }
                },
                itemBuilder: (_) => const [
                  PopupMenuItem(value: 'activity', child: Text('سجل النشاط')),
                  PopupMenuItem(value: 'account', child: Text('حسابي والأمان')),
                  PopupMenuItem(value: 'support', child: Text('الدعم')),
                  PopupMenuItem(value: 'privacy', child: Text('الخصوصية')),
                ],
              ),
              if (account != null)
                IconButton(
                  tooltip: 'تسجيل الخروج',
                  onPressed: busy
                      ? null
                      : () => run(() async {
                          await api.logout();
                          if (mounted) setState(clear);
                        }),
                  icon: const Icon(Icons.logout),
                ),
            ],
          ),
    bottomNavigationBar: account == null
        ? null
        : NavigationBar(
            selectedIndex: tab,
            onDestinationSelected: (index) => setState(() {
              tab = index;
              showActivity = false;
            }),
            destinations: const [
              NavigationDestination(
                icon: Icon(Icons.medical_information_outlined),
                label: 'السجل',
              ),
              NavigationDestination(
                icon: Icon(Icons.description_outlined),
                label: 'المستندات',
              ),
              NavigationDestination(
                icon: Icon(Icons.qr_code),
                label: 'الطوارئ',
              ),
              NavigationDestination(
                icon: Icon(Icons.apartment),
                label: 'العضوية',
              ),
              NavigationDestination(
                icon: Icon(Icons.event_note_outlined),
                label: 'المتابعات',
              ),
            ],
          ),
    body: SafeArea(
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (dueNowTasks.isNotEmpty)
            Card(
              color: const Color(0xfffef3f2),
              margin: const EdgeInsets.only(bottom: 10),
              child: ListTile(
                leading: const Icon(Icons.alarm, color: Color(0xffb42318)),
                title: Text(
                  '⏰ حان الموعد: ${(dueNowTasks.first['title'] ?? '') as String}',
                  style: const TextStyle(fontWeight: FontWeight.bold),
                ),
                subtitle: Text(
                  dueNowTasks.length > 1
                      ? 'وعدد ${dueNowTasks.length - 1} مواعيد أخرى الآن · اضغط للفتح'
                      : 'اضغط للانتقال إلى المواعيد أو تأكيد الإنجاز',
                ),
                trailing: FilledButton.tonal(
                  onPressed: busy
                      ? null
                      : () => run(() async {
                          await api.json(
                            '/me/tasks/${dueNowTasks.first['id']}/state',
                            body: {'completed': true},
                          );
                          await refresh();
                        }),
                  child: const Text('تم ✓'),
                ),
                onTap: () => setState(() => tab = 4),
              ),
            ),
          if (account?['isGuest'] == true)
            Card(
              color: const Color(0xffedf3fc),
              margin: const EdgeInsets.only(bottom: 10),
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Text(
                      'حساب ضيف (Gmail) · بانتظار التفعيل من الأدمن',
                      style: TextStyle(
                        fontWeight: FontWeight.bold,
                        color: brandBlue,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'أنت مسجّل كضيف بحساب ${account?['email'] ?? ''}. سيصلك إشعار ورسالة Gmail فور قيام الأدمن بتفعيل حسابك وربطك بشركتك.',
                    ),
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 8,
                      runSpacing: 6,
                      children: [
                        FilledButton.tonal(
                          onPressed: busy ? null : openGuestJoinDialog,
                          child: const Text('لدي كود شركة'),
                        ),
                        OutlinedButton(
                          onPressed: busy
                              ? null
                              : openGuestActivationRequestDialog,
                          child: const Text('إرسال طلب تفعيل للأدمن'),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          if (account?['platformRole'] == 'OPERATOR')
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: FilledButton.icon(
                onPressed: busy
                    ? null
                    : () => Navigator.of(context).push<void>(
                        MaterialPageRoute(
                          builder: (_) => AdminPanel(
                            request: api.json,
                            currentUserId: account?['id'] as String? ?? '',
                            onReauthMfa: () => api.login(fresh: true),
                            fetchRaw: (p) => api.send(p),
                          ),
                        ),
                      ),
                icon: const Icon(Icons.admin_panel_settings_outlined),
                label: const Text('لوحة الأدمن (الشركات والكول سنتر والموديلز)'),
              ),
            ),
          if (account?['platformRole'] == 'OPERATOR' ||
              (account?['callCenterMemberships'] as List?)?.isNotEmpty == true)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: FilledButton.icon(
                onPressed: busy
                    ? null
                    : () => Navigator.of(context).push<void>(
                        MaterialPageRoute(
                          builder: (_) => CallCenterPanel(
                            request: api.json,
                            fetchRaw: (p) => api.send(p),
                          ),
                        ),
                      ),
                icon: const Icon(Icons.headset_mic_outlined),
                label: const Text('بوابة الكول سنتر (مراجعة الروشتات والتقارير)'),
              ),
            ),
          if ((account?['doctorMemberships'] as List?)?.isNotEmpty == true)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: FilledButton.icon(
                onPressed: busy
                    ? null
                    : () => Navigator.of(context).push<void>(
                        MaterialPageRoute(
                          builder: (_) => DoctorPanel(
                            request: api.json,
                            uploadBinary: (path, bytes, type) async {
                              await api.send(path, body: bytes, type: type);
                            },
                            fetchRaw: (p) => api.send(p),
                          ),
                        ),
                      ),
                icon: const Icon(Icons.local_hospital_outlined),
                label: const Text('بوابة الطبيب / المستشفى (خيار المراجعة الإضافي)'),
              ),
            ),
          if (defaultTargetPlatform == TargetPlatform.android)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: FilledButton.tonalIcon(
                onPressed: () => Navigator.of(context).push<void>(
                  MaterialPageRoute(builder: (_) => const PersonalRecord()),
                ),
                icon: const Icon(Icons.folder_special_outlined),
                label: const Text('ملفي الصحي على الجهاز'),
              ),
            ),
          if (busy) const LinearProgressIndicator(),
          if (notice != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Text(
                notice!,
                style: TextStyle(
                  color: Theme.of(context).colorScheme.primary,
                  fontWeight: FontWeight.bold,
                ),
              ),
            ),
          if (error != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Text(
                error!,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            ),
          ...body().map(
            (item) => Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: item,
            ),
          ),
          if (kDebugMode &&
              const bool.fromEnvironment('PORTAL_LOCAL_EXPERIMENT') &&
              defaultTargetPlatform == TargetPlatform.android)
            OutlinedButton.icon(
              onPressed: () => Navigator.of(context).push<void>(
                MaterialPageRoute(
                  builder: (_) => const LocalDocumentExperiment(),
                ),
              ),
              icon: const Icon(Icons.document_scanner_outlined),
              label: const Text('تجربة قراءة المستند على الجهاز'),
            ),
        ],
      ),
    ),
  );
}

class SignInView extends StatelessWidget {
  const SignInView({
    super.key,
    required this.onIndividual,
    required this.onRegister,
    required this.onRecover,
    required this.onCompany,
    this.googleAvailable = false,
    this.onGoogle,
  });

  final bool googleAvailable;
  final VoidCallback? onGoogle;
  final VoidCallback? onIndividual;
  final VoidCallback? onRegister;
  final VoidCallback? onRecover;
  final VoidCallback? onCompany;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 500),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Container(
              padding: const EdgeInsets.all(24),
              decoration: BoxDecoration(
                gradient: const LinearGradient(
                  begin: Alignment.topRight,
                  end: Alignment.bottomLeft,
                  colors: [
                    Color(0xff0b1f3a),
                    Color(0xff122d54),
                    Color(0xff163569),
                  ],
                ),
                borderRadius: BorderRadius.circular(24),
                border: Border.all(
                  color: const Color(0x3838bdf8),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const MtKhaitBrandMark(size: 42),
                      const SizedBox(width: 12),
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'mediTrust',
                            style: theme.textTheme.titleMedium?.copyWith(
                              color: Colors.white,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          const Text(
                            'خيط السجل الطبي الموحّد',
                            style: TextStyle(
                              color: Color(0xffbae6fd),
                              fontSize: 12,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                  const SizedBox(height: 18),
                  Text(
                    'سجلك الطبي كامل، من أول زيارة',
                    style: theme.textTheme.headlineMedium?.copyWith(
                      color: Colors.white,
                    ),
                  ),
                  const SizedBox(height: 8),
                  const Text(
                    'ارفع الروشتات والتحاليل، تابع مواعيدك، وشارك بطاقة الطوارئ وQR العيادة بأمان.',
                    style: TextStyle(
                      color: Color(0xffcbd9ec),
                      fontSize: 13.5,
                      height: 1.6,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 24),
            Text('تسجيل الدخول', style: theme.textTheme.titleLarge),
            const SizedBox(height: 8),
            const Text(
              'سجّل الدخول بحسابك عبر البريد الإلكتروني وكلمة المرور أو باستخدام دعوة شركتك.',
            ),
            const SizedBox(height: 12),
            FilledButton.icon(
              onPressed: onIndividual,
              icon: const Icon(Icons.person_outline),
              label: const Text('دخول الأفراد'),
            ),
            if (googleAvailable)
              OutlinedButton.icon(
                onPressed: onGoogle,
                icon: const Icon(Icons.login),
                label: const Text('الدخول باستخدام Google'),
              ),
            Wrap(
              alignment: WrapAlignment.spaceBetween,
              children: [
                TextButton(
                  onPressed: onRegister,
                  child: const Text('إنشاء حساب'),
                ),
                TextButton(
                  onPressed: onRecover,
                  child: const Text('نسيت كلمة المرور؟'),
                ),
                TextButton(
                  onPressed: () => launchUrl(
                    Uri.parse('https://accounts.google.com/signin/recovery'),
                    mode: LaunchMode.externalApplication,
                  ),
                  child: const Text('استعادة حساب Google (Gmail)'),
                ),
              ],
            ),
            const SizedBox(height: 20),
            const Text('إدارة العضويات والدعوات من بوابة الشركات.'),
            const SizedBox(height: 8),
            OutlinedButton.icon(
              onPressed: onCompany,
              icon: const Icon(Icons.open_in_new),
              label: const Text('دخول الشركات في المتصفح'),
            ),
          ],
        ),
      ),
    );
  }
}

class AddTaskDialog extends StatefulWidget {
  const AddTaskDialog({super.key});
  @override
  State<AddTaskDialog> createState() => _AddTaskDialogState();
}

class _AddTaskDialogState extends State<AddTaskDialog> {
  final title = TextEditingController();
  String kind = 'APPOINTMENT';
  DateTime? due;
  @override
  void dispose() {
    title.dispose();
    super.dispose();
  }

  Future<void> chooseDate() async {
    final today = DateTime.now();
    final date = await showDatePicker(
      context: context,
      firstDate: DateTime(today.year, today.month, today.day),
      lastDate: DateTime(today.year + 10),
      initialDate: today,
    );
    if (date == null || !mounted) return;
    final time = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.now(),
    );
    if (time == null || !mounted) return;
    setState(
      () => due = DateTime(
        date.year,
        date.month,
        date.day,
        time.hour,
        time.minute,
      ),
    );
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('إضافة متابعة'),
    content: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        DropdownButtonFormField<String>(
          initialValue: kind,
          items: const [
            DropdownMenuItem(value: 'APPOINTMENT', child: Text('موعد')),
            DropdownMenuItem(value: 'FOLLOW_UP', child: Text('متابعة')),
            DropdownMenuItem(value: 'DOCUMENT', child: Text('مستند مطلوب')),
            DropdownMenuItem(value: 'OTHER', child: Text('مهمة شخصية')),
          ],
          onChanged: (value) => setState(() => kind = value!),
        ),
        TextField(
          controller: title,
          maxLength: 180,
          decoration: const InputDecoration(labelText: 'عنوان المتابعة'),
          onChanged: (_) => setState(() {}),
        ),
        OutlinedButton(
          onPressed: chooseDate,
          child: Text(
            due?.toString().substring(0, 16) ?? 'اختيار اليوم والوقت',
          ),
        ),
      ],
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.pop(context),
        child: const Text('رجوع'),
      ),
      FilledButton(
        onPressed: due == null || title.text.trim().isEmpty
            ? null
            : () => Navigator.pop(context, {
                'kind': kind,
                'title': title.text.trim(),
                'dueAt': due!.toUtc().toIso8601String(),
              }),
        child: const Text('حفظ'),
      ),
    ],
  );
}

class EntryRow {
  EntryRow(Map initial)
    : title = TextEditingController(text: initial['title'] as String?),
      date = TextEditingController(
        text: (initial['occurredOn'] as String?)?.split('T').first,
      ),
      values = {
        for (final key in fields.keys)
          key: TextEditingController(text: initial['details']?[key] as String?),
      },
      fieldConfidence = {
        if (initial['fieldConfidence'] is Map)
          for (final entry in (initial['fieldConfidence'] as Map).entries)
            if (entry.value is String)
              entry.key.toString(): entry.value as String,
      };
  final TextEditingController title;
  final TextEditingController date;
  final Map<String, TextEditingController> values;
  final Map<String, String> fieldConfidence;
  void dispose() {
    title.dispose();
    date.dispose();
    for (final input in values.values) {
      input.dispose();
    }
  }
}

class EditEntries extends StatefulWidget {
  const EditEntries({
    super.key,
    this.kind,
    this.initialDetectedType,
    this.schemaVersion,
    this.image,
    this.isPdf = false,
    this.extracted = const [],
    this.editing = false,
  });
  final String? kind;
  final String? initialDetectedType;
  final String? schemaVersion;
  final Uint8List? image;
  final bool isPdf;
  final List<dynamic> extracted;
  final bool editing;
  @override
  State<EditEntries> createState() => _EditEntriesState();
}

class _EditEntriesState extends State<EditEntries> {
  final form = GlobalKey<FormState>();
  late String kind = widget.kind ?? 'CONDITION';
  late String detectedType =
      detectedDocTypes.containsKey(widget.initialDetectedType)
      ? widget.initialDetectedType!
      : (widget.kind == 'MEDICATION' ? 'PRESCRIPTION' : 'LAB_REPORT');
  late final rows = (widget.extracted.isEmpty ? [{}] : widget.extracted)
      .map((entry) => EntryRow(entry as Map))
      .toList();
  bool checked = false;
  String get effectiveEntryKind => widget.image != null
      ? switch (detectedType) {
          'PRESCRIPTION' => 'MEDICATION',
          'LAB_REPORT' => 'LAB_RESULT',
          _ => 'CONDITION',
        }
      : kind;
  List<String> get visibleFields {
    if (widget.image != null) {
      return switch (detectedType) {
        'PRESCRIPTION' => [
          'strength',
          'form',
          'dose',
          'frequency',
          'duration',
          'quantity',
          'prescriber',
          'note',
        ],
        'LAB_REPORT' => ['value', 'unit', 'range', 'flag', 'note'],
        'DISCHARGE_SUMMARY' => [
          'admissionDate',
          'dischargeDate',
          'procedures',
          'dischargeMedications',
          'note',
        ],
        'IMAGING_REPORT' => ['modality', 'bodyPart', 'impression', 'note'],
        _ => ['note'],
      };
    }
    return switch (kind) {
      'MEDICATION' => [
        'strength',
        'form',
        'dose',
        'frequency',
        'duration',
        'quantity',
        'prescriber',
        'note',
      ],
      'LAB_RESULT' => ['value', 'unit', 'range', 'flag', 'note'],
      _ => ['note'],
    };
  }

  String _labelWithConfidence(String baseLabel, String? level) {
    final badge = level != null ? confidenceLabels[level] : null;
    return badge != null ? '$baseLabel ($badge)' : baseLabel;
  }
  @override
  void dispose() {
    for (final row in rows) {
      row.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(
      widget.editing
          ? 'تعديل البند'
          : widget.image == null
          ? 'إضافة للسجل'
          : 'مراجعة المسودة',
    ),
    content: SizedBox(
      width: 480,
      child: Form(
        key: form,
        child: ListView(
          shrinkWrap: true,
          children: [
            if (widget.editing)
              const Text(
                'تعديل بند منشور في بطاقة الطوارئ بيوقف الرابط الحالي لحد ما تنشر الملخص من جديد.',
              ),
            if (widget.image != null) ...[
              if (widget.isPdf)
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.picture_as_pdf),
                  title: const Text('ملف PDF مرفق'),
                  trailing: TextButton(
                    onPressed: () => SharePlus.instance.share(
                      ShareParams(
                        files: [
                          XFile.fromData(
                            widget.image!,
                            mimeType: 'application/pdf',
                          ),
                        ],
                        fileNameOverrides: ['document.pdf'],
                      ),
                    ),
                    child: const Text('فتح PDF'),
                  ),
                )
              else
                InteractiveViewer(
                  child: Image.memory(
                    widget.image!,
                    height: 180,
                    fit: BoxFit.contain,
                  ),
                ),
              const Text(
                'راجع القراءة والوحدات على المستند الأصلي. يمكنك تغيير نوع المستند المكتشف لإظهار الحقول المناسبة فقط.',
              ),
              DropdownButtonFormField<String>(
                initialValue: detectedType,
                decoration: InputDecoration(
                  labelText:
                      'نوع المستند المكتشف (إصدار المخطط ${widget.schemaVersion ?? '2.0'})',
                ),
                items: detectedDocTypes.entries
                    .map(
                      (e) =>
                          DropdownMenuItem(value: e.key, child: Text(e.value)),
                    )
                    .toList(),
                onChanged: (value) {
                  if (value != null) {
                    setState(() {
                      detectedType = value;
                      checked = false;
                    });
                  }
                },
              ),
            ],
            if (widget.kind == null)
              DropdownButtonFormField<String>(
                initialValue: kind,
                items: kinds.entries
                    .map(
                      (e) =>
                          DropdownMenuItem(value: e.key, child: Text(e.value)),
                    )
                    .toList(),
                onChanged: (value) => setState(() => kind = value!),
              ),
            for (final row in rows) ...[
              TextFormField(
                controller: row.title,
                maxLength: 180,
                decoration: InputDecoration(
                  labelText: _labelWithConfidence(
                    'الاسم أو الوصف',
                    row.fieldConfidence['title'],
                  ),
                ),
                validator: (value) =>
                    value?.trim().isEmpty ?? true ? 'أدخل الاسم' : null,
              ),
              for (final key in visibleFields)
                TextFormField(
                  controller: row.values[key],
                  maxLength: 500,
                  decoration: InputDecoration(
                    labelText: _labelWithConfidence(
                      fields[key] ?? key,
                      row.fieldConfidence[key],
                    ),
                  ),
                ),
              TextFormField(
                controller: row.date,
                decoration: const InputDecoration(
                  labelText: 'التاريخ (YYYY-MM-DD)',
                ),
                validator: (value) =>
                    (value?.isNotEmpty ?? false) &&
                        !RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(value!)
                    ? 'اكتب التاريخ بالصيغة الظاهرة'
                    : null,
              ),
              const Divider(),
            ],
            if (widget.image != null) ...[
              OutlinedButton(
                onPressed: rows.length < 16
                    ? () => setState(() => rows.add(EntryRow({})))
                    : null,
                child: const Text('إضافة بند'),
              ),
              if (rows.length > 1)
                TextButton(
                  onPressed: () => setState(() => rows.removeLast().dispose()),
                  child: const Text('حذف آخر بند'),
                ),
              CheckboxListTile(
                value: checked,
                title: const Text('راجعت البنود على الصورة'),
                onChanged: (value) => setState(() => checked = value!),
              ),
            ],
          ],
        ),
      ),
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.pop(context),
        child: const Text('رجوع'),
      ),
      if (widget.image != null)
        TextButton(
          onPressed: () => Navigator.pop(
            context,
            <String, dynamic>{'rows': <Map<String, dynamic>>[]},
          ),
          child: const Text('رفض المسودة'),
        ),
      FilledButton(
        onPressed: widget.image != null && !checked
            ? null
            : () {
                if (!form.currentState!.validate()) return;
                final outputRows = rows
                    .map(
                      (row) => <String, dynamic>{
                        'kind': effectiveEntryKind,
                        'title': row.title.text.trim(),
                        if (row.date.text.isNotEmpty)
                          'occurredOn': row.date.text,
                        'details': {
                          for (final field in visibleFields)
                            if (widget.editing ||
                                row.values[field]!.text.trim().isNotEmpty)
                              field: row.values[field]!.text.trim(),
                        },
                      },
                    )
                    .toList();
                if (widget.image != null) {
                  Navigator.pop(context, <String, dynamic>{
                    'detectedType': detectedType,
                    'rows': outputRows,
                  });
                } else {
                  Navigator.pop(context, outputRows);
                }
              },
        child: Text(widget.image != null ? 'اعتماد في السجل' : 'حفظ'),
      ),
    ],
  );
}

class ChooseSummary extends StatefulWidget {
  const ChooseSummary({
    super.key,
    required this.entries,
    required this.active,
    this.next,
    this.lookup,
  });
  final List<dynamic> entries;
  final bool active;
  final String? next;
  final Future<Map<String, dynamic>> Function(String, String?)? lookup;
  @override
  State<ChooseSummary> createState() => _ChooseSummaryState();
}

class _ChooseSummaryState extends State<ChooseSummary> {
  final name = TextEditingController();
  final search = TextEditingController();
  final selected = <String, dynamic>{};
  late List<dynamic> entries = widget.entries;
  late String? next = widget.next;
  String query = '';
  String bloodType = '';
  String emergencyContact = '';
  String emergencyNotes = '';
  bool shareName = false;
  bool shareBloodType = false;
  bool shareEmergencyContact = false;
  bool shareEmergencyNotes = false;
  bool loading = false, error = false;
  bool consent = false, rotate = false;

  Future<void> load(String q, [String? after]) async {
    final lookup = widget.lookup;
    if (lookup == null || loading) return;
    setState(() {
      loading = true;
      error = false;
    });
    try {
      final result = await lookup(q, after);
      if (!mounted) return;
      final page = result['items'] as List<dynamic>;
      setState(() {
        entries = after == null ? page : [...entries, ...page];
        next = result['next'] as String?;
        query = q;
      });
    } catch (_) {
      if (mounted) setState(() => error = true);
    } finally {
      if (mounted) setState(() => loading = false);
    }
  }

  @override
  void dispose() {
    name.dispose();
    search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('ملخص الطوارئ'),
    content: SizedBox(
      width: 440,
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
          const Text(
            'يمكن لأي شخص يمتلك الرمز فتح الملخص المنشور. فعّل فقط الحقول والبنود التي ترغب في إتاحتها علنًا.',
          ),
          CheckboxListTile(
            value: shareName,
            contentPadding: EdgeInsets.zero,
            title: const Text('مشاركة الاسم على البطاقة'),
            onChanged: (v) => setState(() {
              shareName = v ?? false;
              consent = false;
            }),
          ),
          if (shareName)
            TextField(
              controller: name,
              maxLength: 120,
              onChanged: (_) => setState(() => consent = false),
              decoration: const InputDecoration(labelText: 'اسم للعرض'),
            ),
          CheckboxListTile(
            value: shareBloodType,
            contentPadding: EdgeInsets.zero,
            title: const Text('مشاركة فصيلة الدم'),
            onChanged: (v) => setState(() {
              shareBloodType = v ?? false;
              consent = false;
            }),
          ),
          if (shareBloodType)
            DropdownButtonFormField<String>(
              initialValue: bloodType,
              decoration: const InputDecoration(labelText: 'فصيلة الدم'),
              items: const [
                DropdownMenuItem(value: '', child: Text('اختر فصيلة الدم')),
                DropdownMenuItem(value: 'A+', child: Text('A+')),
                DropdownMenuItem(value: 'A-', child: Text('A-')),
                DropdownMenuItem(value: 'B+', child: Text('B+')),
                DropdownMenuItem(value: 'B-', child: Text('B-')),
                DropdownMenuItem(value: 'AB+', child: Text('AB+')),
                DropdownMenuItem(value: 'AB-', child: Text('AB-')),
                DropdownMenuItem(value: 'O+', child: Text('O+')),
                DropdownMenuItem(value: 'O-', child: Text('O-')),
              ],
              onChanged: (v) => setState(() {
                bloodType = v ?? '';
                consent = false;
              }),
            ),
          CheckboxListTile(
            value: shareEmergencyContact,
            contentPadding: EdgeInsets.zero,
            title: const Text('مشاركة رقم تواصل للطوارئ (غير مفعّل افتراضيًا)'),
            onChanged: (v) => setState(() {
              shareEmergencyContact = v ?? false;
              consent = false;
            }),
          ),
          if (shareEmergencyContact)
            TextFormField(
              initialValue: emergencyContact,
              onChanged: (v) => setState(() {
                emergencyContact = v;
                consent = false;
              }),
              textDirection: TextDirection.ltr,
              decoration: const InputDecoration(
                labelText: 'رقم تواصل للطوارئ',
              ),
            ),
          CheckboxListTile(
            value: shareEmergencyNotes,
            contentPadding: EdgeInsets.zero,
            title: const Text('مشاركة ملاحظات طوارئ إضافية (غير مفعّل افتراضيًا)'),
            onChanged: (v) => setState(() {
              shareEmergencyNotes = v ?? false;
              consent = false;
            }),
          ),
          if (shareEmergencyNotes)
            TextFormField(
              initialValue: emergencyNotes,
              onChanged: (v) => setState(() {
                emergencyNotes = v;
                consent = false;
              }),
              decoration: const InputDecoration(
                labelText: 'ملاحظات طوارئ',
              ),
            ),
          if (widget.lookup != null) ...[
            TextField(
              controller: search,
              maxLength: 120,
              textInputAction: TextInputAction.search,
              decoration: const InputDecoration(
                labelText: 'ابحث عن بند للطوارئ',
              ),
              onSubmitted: (value) => load(value.trim()),
            ),
            OutlinedButton(
              onPressed: loading ? null : () => load(search.text.trim()),
              child: const Text('بحث'),
            ),
          ],
          if (error) const Text('تعذّر تحميل البنود. جرّب البحث مرة تانية.'),
          if (entries.isEmpty && !loading && !error)
            const Text('أضف حالة مرضية أو حساسية أو دواء إلى السجل.'),
          for (final entry in entries)
            CheckboxListTile(
              value: selected.containsKey(entry['id']),
              title: Text(entry['title'] as String),
              subtitle: Text(
                [
                  kinds[entry['kind']],
                  if (entry['kind'] == 'MEDICATION') entry['details']?['dose'],
                ].whereType<String>().join(' · '),
              ),
              onChanged: (value) => setState(() {
                final id = entry['id'] as String;
                if (value != true) {
                  selected.remove(id);
                } else if (selected.length < 20) {
                  selected[id] = entry;
                }
                consent = false;
              }),
            ),
          if (next != null)
            OutlinedButton(
              onPressed: loading ? null : () => load(query, next),
              child: const Text('عرض بنود أقدم'),
            ),
          if (selected.isNotEmpty)
            Wrap(
              spacing: 6,
              children: [
                for (final entry in selected.entries)
                  InputChip(
                    label: Text(entry.value['title'] as String),
                    onDeleted: () => setState(() {
                      selected.remove(entry.key);
                      consent = false;
                    }),
                  ),
              ],
            ),
          if (widget.active)
            CheckboxListTile(
              value: rotate,
              title: const Text('استبدال الكود الحالي'),
              onChanged: (value) => setState(() => rotate = value!),
            ),
          Container(
            margin: const EdgeInsets.symmetric(vertical: 8),
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: const Color(0xFFEDF3FC),
              borderRadius: BorderRadius.circular(10),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'ما سيظهر علنًا في رابط بطاقة الطوارئ:',
                  style: TextStyle(fontWeight: FontWeight.bold),
                ),
                if (shareName && name.text.trim().isNotEmpty)
                  Text('• الاسم: ${name.text.trim()}'),
                if (shareBloodType && bloodType.isNotEmpty)
                  Text('• فصيلة الدم: $bloodType'),
                if (shareEmergencyContact && emergencyContact.trim().isNotEmpty)
                  Text('• رقم الطوارئ: ${emergencyContact.trim()}'),
                if (shareEmergencyNotes && emergencyNotes.trim().isNotEmpty)
                  Text('• ملاحظات الطوارئ: ${emergencyNotes.trim()}'),
                if (selected.isNotEmpty)
                  Text('• البنود الطبية المحددة (${selected.length})'),
                if ((!shareName || name.text.trim().isEmpty) &&
                    (!shareBloodType || bloodType.isEmpty) &&
                    (!shareEmergencyContact || emergencyContact.trim().isEmpty) &&
                    (!shareEmergencyNotes || emergencyNotes.trim().isEmpty) &&
                    selected.isEmpty)
                  const Text('لم تختر أي بيانات للمشاركة بعد.'),
              ],
            ),
          ),
          CheckboxListTile(
            value: consent,
            title: const Text('أوافق على إتاحة البيانات المذكورة أعلاه علنًا عبر رابط البطاقة'),
            onChanged: (value) => setState(() => consent = value!),
          ),
          ],
        ),
      ),
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.pop(context),
        child: const Text('رجوع'),
      ),
      FilledButton(
        onPressed:
            !consent ||
                (selected.isEmpty &&
                    (!shareName || name.text.trim().isEmpty) &&
                    (!shareBloodType || bloodType.isEmpty) &&
                    (!shareEmergencyContact || emergencyContact.trim().isEmpty) &&
                    (!shareEmergencyNotes || emergencyNotes.trim().isEmpty))
            ? null
            : () => Navigator.pop(context, <String, dynamic>{
                'ids': selected.keys.toList(),
                'versions': [
                  for (final entry in selected.values) entry['version'] ?? 0,
                ],
                'name': shareName ? name.text.trim() : '',
                if (shareBloodType && bloodType.isNotEmpty) 'bloodType': bloodType,
                if (shareEmergencyContact && emergencyContact.trim().isNotEmpty)
                  'emergencyContact': emergencyContact.trim(),
                if (shareEmergencyNotes && emergencyNotes.trim().isNotEmpty)
                  'emergencyNotes': emergencyNotes.trim(),
                'consent': true,
                'rotate': rotate,
              }),
        child: const Text('تحقق وانشر'),
      ),
    ],
  );
}

class InvitationDialog extends StatefulWidget {
  const InvitationDialog({super.key});
  @override
  State<InvitationDialog> createState() => _InvitationDialogState();
}

class _InvitationDialogState extends State<InvitationDialog> {
  final input = TextEditingController();
  @override
  void dispose() {
    input.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('دعوة الشركة'),
    content: TextField(
      controller: input,
      textDirection: TextDirection.ltr,
      maxLength: 43,
      autocorrect: false,
      onChanged: (_) => setState(() {}),
      decoration: const InputDecoration(labelText: 'الكود من البريد'),
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.pop(context),
        child: const Text('رجوع'),
      ),
      FilledButton(
        onPressed: RegExp(r'^[\w-]{43}$').hasMatch(input.text.trim())
            ? () => Navigator.pop(context, input.text.trim())
            : null,
        child: const Text('قبول'),
      ),
    ],
  );
}
