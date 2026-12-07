import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'request_error.dart';
import 'v2_panels.dart';

typedef ApiJson = Future<dynamic> Function(String path, {Object? body});

class AdminPanel extends StatefulWidget {
  const AdminPanel({
    super.key,
    required this.request,
    required this.currentUserId,
    required this.onReauthMfa,
    this.fetchRaw,
  });

  final ApiJson request;
  final String currentUserId;
  final Future<void> Function() onReauthMfa;
  final V2Raw? fetchRaw;

  @override
  State<AdminPanel> createState() => _AdminPanelState();
}

class _AdminPanelState extends State<AdminPanel> {
  int section = 0;
  bool busy = false;
  String? error;
  String? notice;
  bool needsMfaReauth = false;
  Future<void> Function()? _pendingRetry;
  List<dynamic> companies = [];
  List<dynamic> queue = [];
  List<dynamic> accounts = [];
  List<dynamic> models = [];
  List<dynamic> supportRequests = [];
  Map<String, dynamic>? analytics;
  int defaultDailyLimit = 5;
  int defaultDailyQuestionLimit = 5;
  Map<String, dynamic>? companyDetails;

  @override
  void initState() {
    super.initState();
    Future.microtask(() {
      if (mounted) loadAll();
    });
  }

  Future<void> run(Future<void> Function() action) async {
    if (busy) return;
    setState(() {
      busy = true;
      error = null;
      notice = null;
      needsMfaReauth = false;
    });
    try {
      await action();
      _pendingRetry = null;
    } on RequestError catch (e) {
      if (mounted) {
        setState(() {
          if (e.status == 403) {
            error = 'يتطلب تنفيذ هذه العملية إعادة التحقق بخطوتين (MFA).';
            needsMfaReauth = true;
            _pendingRetry = action;
          } else {
            error = e.message;
          }
        });
      }
    } catch (_) {
      if (mounted) {
        setState(
          () => error = 'تعذّر إتمام الطلب. راجع البيانات وحاول مرة أخرى.',
        );
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> reauthAndRetry() async {
    final retry = _pendingRetry;
    await run(() async {
      await widget.onReauthMfa();
      if (retry != null) {
        await retry();
      } else {
        await _fetchAll();
      }
    });
  }

  Future<void> _fetchAll() async {
    final results = await Future.wait([
      widget.request('/operations/companies'),
      widget.request('/operations/company-requests'),
      widget.request('/operations/accounts'),
      widget.request('/operations/models'),
      widget.request('/operations/policy'),
      widget.request('/operations/support'),
      widget.request('/operations/analytics').catchError((_) => null),
    ]);
    if (!mounted) return;
    final policy = results[4] as Map?;
    setState(() {
      companies = results[0] as List<dynamic>;
      queue = results[1] as List<dynamic>;
      accounts = results[2] as List<dynamic>;
      models = results[3] as List<dynamic>;
      defaultDailyLimit =
          (policy?['defaultDailyDocumentLimit'] as int?) ?? 5;
      defaultDailyQuestionLimit =
          (policy?['defaultDailyQuestionLimit'] as int?) ?? 5;
      supportRequests = (results[5] as List<dynamic>?) ?? [];
      analytics = results[6] is Map
          ? Map<String, dynamic>.from(results[6] as Map)
          : null;
    });
  }

  Future<void> loadAll() => run(_fetchAll);

  Future<void> openLimitDialog({
    String? accountId,
    int? currentDocLimit,
    int? currentQuestionLimit,
  }) async {
    String docText =
        currentDocLimit?.toString() ??
        (accountId == null ? defaultDailyLimit.toString() : '');
    String qText =
        currentQuestionLimit?.toString() ??
        (accountId == null ? defaultDailyQuestionLimit.toString() : '');
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(
          accountId == null
              ? 'الحدود اليومية الافتراضية'
              : 'تعديل الحدود اليومية للحساب',
        ),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextFormField(
                initialValue: docText,
                onChanged: (v) => docText = v,
                keyboardType: TextInputType.number,
                textDirection: TextDirection.ltr,
                decoration: InputDecoration(
                  labelText: accountId == null
                      ? 'عدد الملفات يوميًا (0 - 1000)'
                      : 'حد الملفات يوميًا (فارغ للافتراضي)',
                ),
              ),
              TextFormField(
                initialValue: qText,
                onChanged: (v) => qText = v,
                keyboardType: TextInputType.number,
                textDirection: TextDirection.ltr,
                decoration: InputDecoration(
                  labelText: accountId == null
                      ? 'عدد أسئلة الذكاء الاصطناعي يوميًا (0 - 1000)'
                      : 'حد الأسئلة يوميًا (فارغ للافتراضي)',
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
            child: const Text('حفظ'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    final docRaw = docText.trim();
    final qRaw = qText.trim();
    final parsedDoc = docRaw.isEmpty ? null : int.tryParse(docRaw);
    final parsedQ = qRaw.isEmpty ? null : int.tryParse(qRaw);
    final invalidGlobal =
        accountId == null &&
        (parsedDoc == null ||
            parsedDoc < 0 ||
            parsedDoc > 1000 ||
            parsedQ == null ||
            parsedQ < 0 ||
            parsedQ > 1000);
    final invalidUser =
        accountId != null &&
        ((docRaw.isNotEmpty &&
                (parsedDoc == null || parsedDoc < 0 || parsedDoc > 1000)) ||
            (qRaw.isNotEmpty &&
                (parsedQ == null || parsedQ < 0 || parsedQ > 1000)));
    if (invalidGlobal || invalidUser) {
      if (mounted) {
        setState(() => error = 'أدخل أرقامًا صحيحة بين 0 و 1000.');
      }
      return;
    }
    await run(() async {
      if (accountId == null) {
        await widget.request(
          '/operations/policy',
          body: {
            'defaultDailyDocumentLimit': parsedDoc,
            'defaultDailyQuestionLimit': parsedQ,
          },
        );
      } else {
        await widget.request(
          '/operations/accounts/$accountId/limit',
          body: {
            'dailyDocumentLimit': parsedDoc,
            'dailyQuestionLimit': parsedQ,
          },
        );
      }
      await _fetchAll();
      if (mounted) setState(() => notice = 'تم تحديث الحدود اليومية.');
    });
  }

  Future<void> openAddCompany() async {
    String nameText = '';
    String adminEmailText = '';
    String companyType = 'COMPANY';
    String delivery = 'direct';
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialog) => AlertDialog(
          title: const Text('إضافة شركة أو مستشفى جديد'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextFormField(
                  initialValue: nameText,
                  onChanged: (v) => nameText = v,
                  decoration: const InputDecoration(labelText: 'اسم الشركة أو المستشفى'),
                ),
                DropdownButtonFormField<String>(
                  initialValue: companyType,
                  decoration: const InputDecoration(labelText: 'نوع الجهة'),
                  items: const [
                    DropdownMenuItem(value: 'COMPANY', child: Text('شركة')),
                    DropdownMenuItem(value: 'HOSPITAL', child: Text('مستشفى / عيادة')),
                  ],
                  onChanged: (v) => setDialog(() => companyType = v ?? 'COMPANY'),
                ),
                TextFormField(
                  initialValue: adminEmailText,
                  onChanged: (v) => adminEmailText = v,
                  keyboardType: TextInputType.emailAddress,
                  textDirection: TextDirection.ltr,
                  decoration: const InputDecoration(
                    labelText: 'بريد مسؤول الجهة',
                  ),
                ),
                DropdownButtonFormField<String>(
                  initialValue: delivery,
                  decoration: const InputDecoration(labelText: 'طريقة الربط'),
                  items: const [
                    DropdownMenuItem(
                      value: 'direct',
                      child: Text('ربط مباشر بالبريد'),
                    ),
                    DropdownMenuItem(
                      value: 'manual',
                      child: Text('كود دعوة يدوي'),
                    ),
                    DropdownMenuItem(
                      value: 'email',
                      child: Text('إرسال بالبريد'),
                    ),
                  ],
                  onChanged: (v) => setDialog(() => delivery = v ?? 'direct'),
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
              child: const Text('إضافة'),
            ),
          ],
        ),
      ),
    );
    if (ok != true) return;
    final companyName = nameText.trim();
    final emailValue = adminEmailText.trim();
    if (companyName.length < 2 || !emailValue.contains('@')) {
      if (mounted) {
        setState(
          () => error = 'أدخل اسم جهة صحيحًا وبريدًا إلكترونيًا صالحًا.',
        );
      }
      return;
    }
    await run(() async {
      final res =
          await widget.request(
                '/operations/companies',
                body: {
                  'name': companyName,
                  'type': companyType,
                  'adminEmail': emailValue,
                  'delivery': delivery,
                },
              )
              as Map<String, dynamic>;
      await _fetchAll();
      final token = (res['invitation'] as Map?)?['token'];
      if (mounted) {
        setState(
          () => notice = token != null
              ? 'تم الإنشاء. كود الدعوة: $token'
              : 'تمت الإضافة والتفعيل بنجاح.',
        );
      }
    });
  }

  Future<void> openActivateGuestDialog(Map<String, dynamic> acc) async {
    final activeCompanies = companies
        .where((c) => c['status'] == 'ACTIVE')
        .toList();
    if (activeCompanies.isEmpty) {
      setState(() => error = 'أضف شركة مفعّلة أولًا لربط الضيف بها.');
      return;
    }
    String selectedCompany = activeCompanies.first['id'] as String;
    String selectedRole = 'MEMBER';
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialog) => AlertDialog(
          title: Text('تفعيل الضيف: ${acc['displayName'] ?? acc['email']}'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                DropdownButtonFormField<String>(
                  initialValue: selectedCompany,
                  decoration: const InputDecoration(labelText: 'اختر الشركة'),
                  items: [
                    for (final c in activeCompanies)
                      DropdownMenuItem<String>(
                        value: c['id'] as String,
                        child: Text(c['name'] as String),
                      ),
                  ],
                  onChanged: (v) =>
                      setDialog(() => selectedCompany = v ?? selectedCompany),
                ),
                DropdownButtonFormField<String>(
                  initialValue: selectedRole,
                  decoration: const InputDecoration(labelText: 'الدور'),
                  items: const [
                    DropdownMenuItem(value: 'MEMBER', child: Text('عضو مشترك')),
                    DropdownMenuItem(
                      value: 'CALL_CENTER',
                      child: Text('موظف كول سنتر'),
                    ),
                    DropdownMenuItem(
                      value: 'DOCTOR',
                      child: Text('طبيب (خيار إضافي)'),
                    ),
                    DropdownMenuItem(value: 'ADMIN', child: Text('مسؤول شركة')),
                  ],
                  onChanged: (v) =>
                      setDialog(() => selectedRole = v ?? 'MEMBER'),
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
              child: const Text('تفعيل وربط ✓'),
            ),
          ],
        ),
      ),
    );
    if (ok != true) return;
    await run(() async {
      await widget.request(
        '/operations/accounts/${acc['id']}/activate',
        body: {'companyId': selectedCompany, 'role': selectedRole},
      );
      await _fetchAll();
      if (mounted) {
        setState(
          () => notice =
              'تم تفعيل حساب الضيف وربطه بالشركة وإرسال إشعار وإيميل له.',
        );
      }
    });
  }

  Future<void> openAddAccount() async {
    String emailText = '';
    String displayNameText = '';
    String role = 'USER';
    String? companyId;
    String companyRole = 'MEMBER';
    final activeCompanies = companies
        .where((c) => c['status'] == 'ACTIVE')
        .toList();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialog) => AlertDialog(
          title: const Text('إضافة فرد جديد'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextFormField(
                  initialValue: emailText,
                  onChanged: (v) => emailText = v,
                  keyboardType: TextInputType.emailAddress,
                  textDirection: TextDirection.ltr,
                  decoration: const InputDecoration(
                    labelText: 'البريد الإلكتروني',
                  ),
                ),
                TextFormField(
                  initialValue: displayNameText,
                  onChanged: (v) => displayNameText = v,
                  decoration: const InputDecoration(
                    labelText: 'الاسم (اختياري)',
                  ),
                ),
                DropdownButtonFormField<String>(
                  initialValue: role,
                  decoration: const InputDecoration(
                    labelText: 'صلاحية المنصة',
                  ),
                  items: const [
                    DropdownMenuItem(value: 'USER', child: Text('فرد')),
                    DropdownMenuItem(
                      value: 'OPERATOR',
                      child: Text('أدمن المنصة'),
                    ),
                  ],
                  onChanged: (v) => setDialog(() => role = v ?? 'USER'),
                ),
                DropdownButtonFormField<String?>(
                  initialValue: companyId,
                  decoration: const InputDecoration(
                    labelText: 'الشركة (اختياري)',
                  ),
                  items: [
                    const DropdownMenuItem<String?>(
                      value: null,
                      child: Text('بدون شركة'),
                    ),
                    ...activeCompanies.map(
                      (c) => DropdownMenuItem<String?>(
                        value: c['id'] as String,
                        child: Text(c['name'] as String),
                      ),
                    ),
                  ],
                  onChanged: (v) => setDialog(() => companyId = v),
                ),
                if (companyId != null)
                  DropdownButtonFormField<String>(
                    initialValue: companyRole,
                    decoration: const InputDecoration(
                      labelText: 'الدور في الشركة',
                    ),
                    items: const [
                      DropdownMenuItem(value: 'MEMBER', child: Text('عضو')),
                      DropdownMenuItem(value: 'CALL_CENTER', child: Text('موظف كول سنتر')),
                      DropdownMenuItem(value: 'DOCTOR', child: Text('طبيب (خيار إضافي)')),
                      DropdownMenuItem(
                        value: 'ADMIN',
                        child: Text('مسؤول الجهة'),
                      ),
                    ],
                    onChanged: (v) =>
                        setDialog(() => companyRole = v ?? 'MEMBER'),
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
              child: const Text('إضافة'),
            ),
          ],
        ),
      ),
    );
    if (ok != true) return;
    final emailValue = emailText.trim();
    if (!emailValue.contains('@')) {
      if (mounted) setState(() => error = 'أدخل بريدًا إلكترونيًا صالحًا.');
      return;
    }
    await run(() async {
      await widget.request(
        '/operations/accounts',
        body: {
          'email': emailValue,
          if (displayNameText.trim().isNotEmpty)
            'displayName': displayNameText.trim(),
          'platformRole': role,
          'companyId': ?companyId,
          if (companyId != null) 'companyRole': companyRole,
        },
      );
      await _fetchAll();
      if (mounted) setState(() => notice = 'تمت إضافة الحساب بنجاح.');
    });
  }

  String _defaultModelId(String target, String provider) {
    if (target == 'MOBILE_GGUF') return 'qwen3-1.7b-q4.gguf';
    return switch (provider) {
      'openai' => 'gpt-4.1-mini',
      'claude' => 'claude-sonnet-4-5',
      'local' => 'qwen2.5vl:7b',
      _ => 'gemini-3.5-flash',
    };
  }

  Future<void> openAddModel() async {
    String nameText = '';
    String target = 'SERVER_OCR';
    String provider = 'gemini';
    String modelIdText = _defaultModelId(target, provider);
    String apiKeyText = '';
    String endpointText = '';
    bool isDefault = false;
    String? dialogError;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialog) => AlertDialog(
          title: const Text('إضافة موديل جديد'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (dialogError != null)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Text(
                      dialogError!,
                      style: TextStyle(
                        color: Theme.of(ctx).colorScheme.error,
                        fontSize: 13,
                      ),
                    ),
                  ),
                TextFormField(
                  initialValue: nameText,
                  onChanged: (v) => nameText = v,
                  decoration: const InputDecoration(
                    labelText: 'اسم العرض (مثال: ChatGPT 4.1)',
                  ),
                ),
                DropdownButtonFormField<String>(
                  initialValue: target,
                  decoration: const InputDecoration(labelText: 'نوع الموديل'),
                  items: const [
                    DropdownMenuItem(
                      value: 'SERVER_OCR',
                      child: Text('موديل ذكاء اصطناعي (خادم)'),
                    ),
                    DropdownMenuItem(
                      value: 'MOBILE_GGUF',
                      child: Text('موديل محلي للموبايل (GGUF)'),
                    ),
                  ],
                  onChanged: (v) => setDialog(() {
                    target = v ?? 'SERVER_OCR';
                    modelIdText = _defaultModelId(target, provider);
                    dialogError = null;
                    if (target == 'MOBILE_GGUF') {
                      apiKeyText = '';
                    } else if (provider != 'local') {
                      endpointText = '';
                    }
                  }),
                ),
                if (target == 'SERVER_OCR')
                  DropdownButtonFormField<String>(
                    initialValue: provider,
                    decoration: const InputDecoration(labelText: 'المزوّد'),
                    items: const [
                      DropdownMenuItem(
                        value: 'gemini',
                        child: Text('Google Gemini'),
                      ),
                      DropdownMenuItem(
                        value: 'openai',
                        child: Text('ChatGPT (OpenAI)'),
                      ),
                      DropdownMenuItem(
                        value: 'claude',
                        child: Text('Claude (Anthropic)'),
                      ),
                      DropdownMenuItem(
                        value: 'local',
                        child: Text('Ollama محلي'),
                      ),
                    ],
                    onChanged: (v) => setDialog(() {
                      provider = v ?? 'gemini';
                      modelIdText = _defaultModelId(target, provider);
                      dialogError = null;
                      if (provider != 'local') {
                        endpointText = '';
                      } else {
                        apiKeyText = '';
                      }
                    }),
                  ),
                TextFormField(
                  key: ValueKey('modelId-$target-$provider'),
                  initialValue: modelIdText,
                  onChanged: (v) => modelIdText = v,
                  textDirection: TextDirection.ltr,
                  decoration: InputDecoration(
                    labelText: target == 'MOBILE_GGUF'
                        ? 'اسم ملف .gguf'
                        : 'معرّف الموديل (Model ID)',
                    hintText: _defaultModelId(target, provider),
                  ),
                ),
                if (target == 'SERVER_OCR' && provider != 'local') ...[
                  TextFormField(
                    key: ValueKey('apiKey-$provider'),
                    initialValue: apiKeyText,
                    onChanged: (v) => apiKeyText = v,
                    obscureText: true,
                    textDirection: TextDirection.ltr,
                    decoration: const InputDecoration(
                      labelText: 'API Key للموديل',
                    ),
                  ),
                  if (provider == 'openai' || provider == 'claude')
                    const Padding(
                      padding: EdgeInsets.only(top: 4),
                      child: Text(
                        'أضف API Key لتشغيل هذا المزوّد مباشرة في قراءة الروشتات والأسئلة.',
                        style: TextStyle(fontSize: 12),
                      ),
                    ),
                ],
                if (target == 'MOBILE_GGUF' || provider == 'local')
                  TextFormField(
                    key: ValueKey('endpoint-$target-$provider'),
                    initialValue: endpointText,
                    onChanged: (v) => endpointText = v,
                    textDirection: TextDirection.ltr,
                    decoration: InputDecoration(
                      labelText: target == 'MOBILE_GGUF'
                          ? 'رابط HTTPS (اختياري)'
                          : 'رابط Ollama (اختياري)',
                      hintText: target == 'MOBILE_GGUF'
                          ? 'https://...'
                          : 'http://ollama:11434/api/chat',
                    ),
                  ),
                CheckboxListTile(
                  value: isDefault,
                  contentPadding: EdgeInsets.zero,
                  title: const Text('تعيين كافتراضي'),
                  onChanged: (v) => setDialog(() => isDefault = v ?? false),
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
              onPressed: () {
                final cleanName = nameText.trim();
                final cleanModel = modelIdText.trim();
                final cleanKey = apiKeyText.trim();
                if (cleanName.isEmpty) {
                  setDialog(() => dialogError = 'أدخل اسم العرض للموديل.');
                  return;
                }
                if (cleanModel.isEmpty || RegExp(r'\s').hasMatch(cleanModel)) {
                  setDialog(
                    () => dialogError =
                        'معرّف الموديل لا يجب أن يحتوي على مسافات (مثال: ${_defaultModelId(target, provider)}).',
                  );
                  return;
                }
                if (target == 'SERVER_OCR' &&
                    provider != 'local' &&
                    cleanKey.isNotEmpty &&
                    cleanKey.length < 8) {
                  setDialog(
                    () => dialogError =
                        'مفتاح الـ API قصير جدًا (8 أحرف على الأقل).',
                  );
                  return;
                }
                Navigator.pop(ctx, true);
              },
              child: const Text('إضافة'),
            ),
          ],
        ),
      ),
    );
    if (ok != true) return;
    var finalModelId = modelIdText.trim();
    if (target == 'MOBILE_GGUF' &&
        !finalModelId.toLowerCase().endsWith('.gguf')) {
      finalModelId = '$finalModelId.gguf';
    }
    final cleanKey = apiKeyText.trim();
    final cleanEndpoint = endpointText.trim();
    final payload = <String, dynamic>{
      'name': nameText.trim(),
      'target': target,
      if (target == 'SERVER_OCR') 'provider': provider,
      'modelId': finalModelId,
      if (target == 'SERVER_OCR' && provider != 'local' && cleanKey.isNotEmpty)
        'apiKey': cleanKey,
      if ((target == 'MOBILE_GGUF' || provider == 'local') &&
          cleanEndpoint.isNotEmpty)
        'endpointUrl': cleanEndpoint,
      'enabled': true,
      'isDefault': isDefault,
    };
    await run(() async {
      await widget.request('/operations/models', body: payload);
      await _fetchAll();
      if (mounted) setState(() => notice = 'تمت إضافة الموديل بنجاح.');
    });
  }

  Future<void> openAddMember(String companyId) async {
    String emailText = '';
    String role = 'MEMBER';
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialog) => AlertDialog(
          title: const Text('إضافة فرد للشركة'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextFormField(
                  initialValue: emailText,
                  onChanged: (v) => emailText = v,
                  keyboardType: TextInputType.emailAddress,
                  textDirection: TextDirection.ltr,
                  decoration: const InputDecoration(
                    labelText: 'البريد الإلكتروني',
                  ),
                ),
                DropdownButtonFormField<String>(
                  initialValue: role,
                  decoration: const InputDecoration(labelText: 'الدور'),
                  items: const [
                    DropdownMenuItem(value: 'MEMBER', child: Text('عضو')),
                    DropdownMenuItem(value: 'CALL_CENTER', child: Text('موظف كول سنتر')),
                    DropdownMenuItem(value: 'DOCTOR', child: Text('طبيب (خيار إضافي)')),
                    DropdownMenuItem(value: 'ADMIN', child: Text('مسؤول الجهة')),
                  ],
                  onChanged: (v) => setDialog(() => role = v ?? 'MEMBER'),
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
              child: const Text('إضافة'),
            ),
          ],
        ),
      ),
    );
    if (ok != true) return;
    if (!emailText.trim().contains('@')) {
      if (mounted) setState(() => error = 'أدخل بريدًا إلكترونيًا صالحًا.');
      return;
    }
    await run(() async {
      await widget.request(
        '/operations/companies/$companyId/members',
        body: {
          'email': emailText.trim(),
          'role': role,
          'delivery': 'direct',
        },
      );
      final details =
          await widget.request('/operations/companies/$companyId')
              as Map<String, dynamic>;
      await _fetchAll();
      if (mounted) setState(() => companyDetails = details);
    });
  }

  Future<void> openModelKeyDialog(String modelId) async {
    String keyText = '';
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('تحديث API Key'),
        content: SingleChildScrollView(
          child: TextFormField(
            initialValue: keyText,
            onChanged: (v) => keyText = v,
            obscureText: true,
            textDirection: TextDirection.ltr,
            decoration: const InputDecoration(
              labelText: 'API Key الجديد (أو فارغ للإزالة)',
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
            child: const Text('حفظ'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    await run(() async {
      await widget.request(
        '/operations/models/$modelId/key',
        body: {
          'apiKey': keyText.trim().isEmpty ? null : keyText.trim(),
        },
      );
      await _fetchAll();
      if (mounted) setState(() => notice = 'تم تحديث مفتاح الموديل.');
    });
  }

  Future<void> openApproveQuotaDialog({
    required String requestId,
    required String accountId,
    required String email,
    int? currentQuestionLimit,
  }) async {
    String qText = (currentQuestionLimit ?? 20).toString();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('تعديل حد الأسئلة وإغلاق الطلب'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('المستخدم: $email'),
              const SizedBox(height: 8),
              TextFormField(
                initialValue: qText,
                onChanged: (v) => qText = v,
                keyboardType: TextInputType.number,
                textDirection: TextDirection.ltr,
                decoration: const InputDecoration(
                  labelText: 'الحد اليومي الجديد للأسئلة (0 - 1000)',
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
            child: const Text('تطبيق وإغلاق'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    final parsed = int.tryParse(qText.trim());
    if (parsed == null || parsed < 0 || parsed > 1000) {
      if (mounted) setState(() => error = 'أدخل رقمًا صحيحًا بين 0 و 1000.');
      return;
    }
    await run(() async {
      await widget.request(
        '/operations/accounts/$accountId/limit',
        body: {'dailyQuestionLimit': parsed},
      );
      await widget.request(
        '/operations/support/$requestId/state',
        body: {'status': 'RESOLVED'},
      );
      await _fetchAll();
      if (mounted) setState(() => notice = 'تم تحديث حد الأسئلة وإغلاق الطلب.');
    });
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: const Text('لوحة إدارة المنصة'),
      actions: [
        if (widget.fetchRaw != null)
          IconButton(
            tooltip: 'بوابة الكول سنتر',
            onPressed: busy
                ? null
                : () => Navigator.of(context).push<void>(
                    MaterialPageRoute(
                      builder: (_) => CallCenterPanel(
                        request: widget.request,
                        fetchRaw: widget.fetchRaw!,
                      ),
                    ),
                  ),
            icon: const Icon(Icons.headset_mic_outlined),
          ),
        IconButton(
          tooltip: 'تحديث',
          onPressed: busy ? null : loadAll,
          icon: const Icon(Icons.refresh),
        ),
        IconButton(
          tooltip: 'تحقق MFA',
          onPressed: busy ? null : () => run(widget.onReauthMfa),
          icon: const Icon(Icons.verified_user_outlined),
        ),
      ],
    ),
    bottomNavigationBar: NavigationBar(
      selectedIndex: section,
      onDestinationSelected: (i) => setState(() => section = i),
      destinations: const [
        NavigationDestination(icon: Icon(Icons.apartment), label: 'الشركات'),
        NavigationDestination(
          icon: Icon(Icons.people_outline),
          label: 'الحسابات',
        ),
        NavigationDestination(icon: Icon(Icons.memory), label: 'الموديلز'),
        NavigationDestination(
          icon: Icon(Icons.support_agent_outlined),
          label: 'الطلبات',
        ),
        NavigationDestination(
          icon: Icon(Icons.analytics_outlined),
          label: 'الإحصائيات',
        ),
      ],
    ),
    floatingActionButton: section >= 3
        ? null
        : FloatingActionButton.extended(
            onPressed: busy
                ? null
                : () => section == 0
                      ? openAddCompany()
                      : section == 1
                      ? openAddAccount()
                      : openAddModel(),
            icon: const Icon(Icons.add),
            label: Text(
              section == 0
                  ? 'إضافة شركة'
                  : section == 1
                  ? 'إضافة فرد'
                  : 'إضافة موديل',
            ),
          ),
    body: SafeArea(
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (busy) const LinearProgressIndicator(),
          if (error != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    error!,
                    style: TextStyle(color: Theme.of(context).colorScheme.error),
                  ),
                  if (needsMfaReauth) ...[
                    const SizedBox(height: 6),
                    FilledButton.icon(
                      onPressed: busy ? null : reauthAndRetry,
                      icon: const Icon(Icons.verified_user_outlined),
                      label: const Text('تأكيد جلسة الأدمن (MFA) وإكمال العملية'),
                    ),
                  ],
                ],
              ),
            ),
          if (notice != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: SelectableText(
                notice!,
                style: const TextStyle(fontWeight: FontWeight.bold),
              ),
            ),
          if (section == 0) ...[
            if (queue.isNotEmpty) ...[
              const Text(
                'طلبات الشركات المعلّقة',
                style: TextStyle(fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 6),
              for (final q in queue)
                Card(
                  child: ListTile(
                    title: Text(q['name'] as String),
                    subtitle: Text(q['status'] as String),
                    trailing: FilledButton(
                      onPressed: busy
                          ? null
                          : () => run(() async {
                              final res =
                                  await widget.request(
                                        '/operations/companies/${q['id']}/activate',
                                        body: {'delivery': 'manual'},
                                      )
                                      as Map<String, dynamic>;
                              await _fetchAll();
                              if (mounted) {
                                setState(
                                  () => notice =
                                      'تم التفعيل. كود المسؤول: ${res['token']}',
                                );
                              }
                            }),
                      child: const Text('تفعيل'),
                    ),
                  ),
                ),
              const SizedBox(height: 12),
            ],
            const Text(
              'جميع الشركات',
              style: TextStyle(fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 6),
            for (final c in companies)
              Card(
                child: ListTile(
                  title: Text(
                    '${c['name']}${c['type'] == 'HOSPITAL' ? ' · مستشفى' : ''}',
                  ),
                  subtitle: Text(
                    '${c['status'] == 'ACTIVE' ? 'مفعّلة' : 'معلّقة'} · مسؤولون: ${c['adminCount'] ?? 0} · كول سنتر: ${c['callCenterCount'] ?? 0} · أطباء: ${c['doctorCount'] ?? 0} · أفراد: ${c['memberCount'] ?? 0}${c['joinCode'] != null ? '\nكود التسجيل: ${c['joinCode']}' : ''}',
                  ),
                  isThreeLine: c['joinCode'] != null,
                  trailing: PopupMenuButton<String>(
                    onSelected: (action) {
                      if (action == 'copy_code' && c['joinCode'] != null) {
                        Clipboard.setData(
                          ClipboardData(text: c['joinCode'] as String),
                        );
                        setState(
                          () => notice = 'تم نسخ كود الشركة: ${c['joinCode']}',
                        );
                        return;
                      }
                      if (action == 'rotate_code') {
                        run(() async {
                          final res =
                              await widget.request(
                                    '/operations/companies/${c['id']}/join-code/rotate',
                                    body: {},
                                  )
                                  as Map<String, dynamic>;
                          await _fetchAll();
                          if (mounted) {
                            setState(
                              () => notice =
                                  'تم تجديد كود الشركة: ${res['joinCode']}',
                            );
                          }
                        });
                        return;
                      }
                      if (action == 'members') {
                        run(() async {
                          final d =
                              await widget.request(
                                    '/operations/companies/${c['id']}',
                                  )
                                  as Map<String, dynamic>;
                          if (mounted) setState(() => companyDetails = d);
                        });
                      }
                    },
                    itemBuilder: (_) => [
                      const PopupMenuItem(
                        value: 'members',
                        child: Text('إدارة الأعضاء'),
                      ),
                      if (c['joinCode'] != null)
                        const PopupMenuItem(
                          value: 'copy_code',
                          child: Text('نسخ كود الشركة'),
                        ),
                      const PopupMenuItem(
                        value: 'rotate_code',
                        child: Text('تجديد كود الشركة'),
                      ),
                    ],
                  ),
                ),
              ),
            if (companyDetails != null) ...[
              const SizedBox(height: 12),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    'أعضاء: ${(companyDetails!['company'] as Map)['name']}',
                    style: const TextStyle(fontWeight: FontWeight.bold),
                  ),
                  FilledButton.tonal(
                    onPressed: busy
                        ? null
                        : () => openAddMember(
                            (companyDetails!['company'] as Map)['id'] as String,
                          ),
                    child: const Text('إضافة عضو'),
                  ),
                ],
              ),
              for (final m in (companyDetails!['memberships'] as List))
                Card(
                  child: ListTile(
                    title: Text(
                      ((m['user'] as Map)['displayName'] ??
                              (m['user'] as Map)['email'])
                          as String,
                    ),
                    subtitle: Text(
                      '${(m['user'] as Map)['email']} · ${m['role'] == 'ADMIN' ? 'مسؤول' : m['role'] == 'DOCTOR' ? 'طبيب' : 'عضو'} · ${m['endedAt'] != null ? 'منتهية' : 'نشطة'}',
                    ),
                    trailing: m['endedAt'] == null
                        ? TextButton(
                            onPressed: busy
                                ? null
                                : () => run(() async {
                                    final cid =
                                        (companyDetails!['company']
                                                as Map)['id']
                                            as String;
                                    await widget.request(
                                      '/operations/companies/$cid/memberships/${m['id']}/end',
                                      body: {},
                                    );
                                    final d =
                                        await widget.request(
                                              '/operations/companies/$cid',
                                            )
                                            as Map<String, dynamic>;
                                    await _fetchAll();
                                    if (mounted) {
                                      setState(() => companyDetails = d);
                                    }
                                  }),
                            child: const Text('إنهاء'),
                          )
                        : null,
                  ),
                ),
            ],
          ] else if (section == 1) ...[
            if (accounts.any((a) => a['isGuest'] == true)) ...[
              const Text(
                'ضيوف بانتظار التفعيل (Gmail)',
                style: TextStyle(fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 6),
              for (final g in accounts.where((a) => a['isGuest'] == true))
                Card(
                  color: const Color(0xffedf3fc),
                  child: ListTile(
                    title: Text((g['displayName'] ?? g['email']) as String),
                    subtitle: Text('${g['email']} · ضيف بانتظار التفعيل'),
                    trailing: FilledButton(
                      onPressed: busy
                          ? null
                          : () => openActivateGuestDialog(
                              Map<String, dynamic>.from(g as Map),
                            ),
                      child: const Text('تفعيل وربط'),
                    ),
                  ),
                ),
              const Divider(height: 20),
            ],
            Card(
              child: ListTile(
                title: const Text('الحدود اليومية الافتراضية'),
                subtitle: Text(
                  'ملفات: $defaultDailyLimit/يوم · أسئلة: $defaultDailyQuestionLimit/يوم',
                ),
                trailing: TextButton(
                  onPressed: busy ? null : () => openLimitDialog(),
                  child: const Text('تعديل'),
                ),
              ),
            ),
            for (final a in accounts)
              Card(
                child: ListTile(
                  title: Text((a['displayName'] ?? a['email']) as String),
                  subtitle: Text(
                    '${a['email']} · ${a['platformRole'] == 'OPERATOR' ? 'أدمن' : (a['isGuest'] == true ? 'ضيف · بانتظار التفعيل' : 'مشترك مفعّل')} · ${a['disabledAt'] != null ? 'موقوف' : (a['pending'] == true ? 'بانتظار أول دخول' : 'نشط')} · ملفات: ${a['dailyDocumentLimit'] ?? '$defaultDailyLimit (افتراضي)'} · أسئلة: ${a['dailyQuestionLimit'] ?? '$defaultDailyQuestionLimit (افتراضي)'}',
                  ),
                  trailing: PopupMenuButton<String>(
                    onSelected: (action) {
                      if (action == 'activate_guest') {
                        openActivateGuestDialog(
                          Map<String, dynamic>.from(a as Map),
                        );
                        return;
                      }
                      if (action == 'edit_limit') {
                        openLimitDialog(
                          accountId: a['id'] as String,
                          currentDocLimit: a['dailyDocumentLimit'] as int?,
                          currentQuestionLimit: a['dailyQuestionLimit'] as int?,
                        );
                        return;
                      }
                      run(() async {
                        if (action == 'toggle_state') {
                          await widget.request(
                            '/operations/accounts/${a['id']}/state',
                            body: {'disabled': a['disabledAt'] == null},
                          );
                        } else if (action == 'toggle_role') {
                          await widget.request(
                            '/operations/accounts/${a['id']}/role',
                            body: {
                              'platformRole': a['platformRole'] == 'OPERATOR'
                                  ? 'USER'
                                  : 'OPERATOR',
                            },
                          );
                        }
                        await _fetchAll();
                      });
                    },
                    itemBuilder: (_) => [
                      if (a['isGuest'] == true)
                        const PopupMenuItem(
                          value: 'activate_guest',
                          child: Text('تفعيل وربط بشركة'),
                        ),
                      const PopupMenuItem(
                        value: 'edit_limit',
                        child: Text('تعديل الحدود اليومية'),
                      ),
                      if (a['id'] != widget.currentUserId) ...[
                        PopupMenuItem(
                          value: 'toggle_state',
                          child: Text(
                            a['disabledAt'] != null
                                ? 'إعادة التفعيل'
                                : 'إيقاف الحساب',
                          ),
                        ),
                        PopupMenuItem(
                          value: 'toggle_role',
                          child: Text(
                            a['platformRole'] == 'OPERATOR'
                                ? 'تحويل لفرد'
                                : 'ترقية لأدمن',
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
          ] else if (section == 2) ...[
            for (final m in models)
              Card(
                child: ListTile(
                  title: Text(
                    m['isDefault'] == true
                        ? '${m['name']} · افتراضي'
                        : '${m['name']}',
                  ),
                  subtitle: Text(
                    '${m['target'] == 'MOBILE_GGUF' ? 'موبايل GGUF' : 'خادم (${m['provider']})'} · ${m['modelId']} · ${m['enabled'] == true ? 'مفعّل' : 'معطّل'}${m['target'] == 'SERVER_OCR' && m['provider'] != 'local' ? (m['hasApiKey'] == true ? ' · Key محفوظ' : ' · من البيئة') : ''}',
                  ),
                  trailing: PopupMenuButton<String>(
                    onSelected: (action) async {
                      if (action == 'key') {
                        await openModelKeyDialog(m['id'] as String);
                        return;
                      }
                      await run(() async {
                        if (action == 'toggle') {
                          await widget.request(
                            '/operations/models/${m['id']}/state',
                            body: {'enabled': !(m['enabled'] == true)},
                          );
                        } else if (action == 'default') {
                          await widget.request(
                            '/operations/models/${m['id']}/state',
                            body: {'isDefault': true},
                          );
                        } else if (action == 'delete') {
                          await widget.request(
                            '/operations/models/${m['id']}/delete',
                            body: {},
                          );
                        }
                        await _fetchAll();
                      });
                    },
                    itemBuilder: (_) => [
                      if (m['target'] == 'SERVER_OCR' &&
                          m['provider'] != 'local')
                        const PopupMenuItem(
                          value: 'key',
                          child: Text('تحديث API Key'),
                        ),
                      PopupMenuItem(
                        value: 'toggle',
                        child: Text(m['enabled'] == true ? 'تعطيل' : 'تفعيل'),
                      ),
                      if (m['isDefault'] != true)
                        const PopupMenuItem(
                          value: 'default',
                          child: Text('تعيين كافتراضي'),
                        ),
                      const PopupMenuItem(value: 'delete', child: Text('حذف')),
                    ],
                  ),
                ),
              ),
          ] else if (section == 3) ...[
            if (supportRequests.isEmpty)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 16),
                child: Text('لا توجد طلبات دعم أو زيادة أسئلة حاليًا.'),
              ),
            for (final r in supportRequests)
              Card(
                child: ListTile(
                  title: Text(
                    '${switch (r['kind']) {
                      'QUOTA_INCREASE' => 'طلب زيادة أسئلة الذكاء الاصطناعي',
                      'CORRECTION' => 'تصحيح بيانات',
                      'DELETION' => 'طلب حذف بيانات',
                      _ => 'دعم الحساب',
                    }} · ${switch (r['status']) {
                      'IN_PROGRESS' => 'قيد المراجعة',
                      'RESOLVED' => 'مغلق',
                      _ => 'مفتوح',
                    }}',
                  ),
                  subtitle: Text(
                    '${((r['user'] as Map?)?['email'] ?? '')}${r['kind'] == 'QUOTA_INCREASE' ? ' · الحد الحالي: ${((r['user'] as Map?)?['dailyQuestionLimit']) ?? '$defaultDailyQuestionLimit (افتراضي)'}/يوم' : ''}\n${r['message'] ?? ''}',
                  ),
                  isThreeLine: true,
                  trailing: PopupMenuButton<String>(
                    onSelected: (action) {
                      if (action == 'approve_quota') {
                        final u = r['user'] as Map?;
                        if (u?['id'] != null) {
                          openApproveQuotaDialog(
                            requestId: r['id'] as String,
                            accountId: u!['id'] as String,
                            email: (u['email'] ?? '') as String,
                            currentQuestionLimit:
                                u['dailyQuestionLimit'] as int?,
                          );
                        }
                        return;
                      }
                      run(() async {
                        await widget.request(
                          '/operations/support/${r['id']}/state',
                          body: {'status': action},
                        );
                        await _fetchAll();
                      });
                    },
                    itemBuilder: (_) => [
                      if (r['kind'] == 'QUOTA_INCREASE' &&
                          (r['user'] as Map?)?['id'] != null)
                        const PopupMenuItem(
                          value: 'approve_quota',
                          child: Text('تعديل حد الأسئلة وإغلاق'),
                        ),
                      const PopupMenuItem(
                        value: 'OPEN',
                        child: Text('حالة: مفتوح'),
                      ),
                      const PopupMenuItem(
                        value: 'IN_PROGRESS',
                        child: Text('حالة: قيد المراجعة'),
                      ),
                      const PopupMenuItem(
                        value: 'RESOLVED',
                        child: Text('حالة: مغلق'),
                      ),
                    ],
                  ),
                ),
              ),
          ] else ...[
            if (analytics == null)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 16),
                child: Text('اضغط تحديث لعرض إحصائيات المنصة.'),
              )
            else ...[
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final stat in [
                    ('المستخدمون', (analytics!['totals'] as Map?)?['users']),
                    ('الشركات', (analytics!['totals'] as Map?)?['activeCompanies']),
                    ('المستشفيات', (analytics!['totals'] as Map?)?['hospitals']),
                    ('الكول سنتر', (analytics!['totals'] as Map?)?['callCenterAgents']),
                    ('الأطباء', (analytics!['totals'] as Map?)?['doctors']),
                    ('المستندات', (analytics!['totals'] as Map?)?['totalDocuments']),
                    ('أسئلة AI اليوم', (analytics!['totals'] as Map?)?['aiQuestionsToday']),
                    ('إجمالي AI', (analytics!['totals'] as Map?)?['aiQuestionsTotal']),
                    ('مراجعات مفتوحة', (analytics!['totals'] as Map?)?['reviewsPending']),
                    ('مراجعات معتمدة', (analytics!['totals'] as Map?)?['reviewsVerified']),
                  ])
                    Chip(label: Text('${stat.$1}: ${stat.$2 ?? 0}')),
                ],
              ),
              const SizedBox(height: 12),
              const Text(
                'نشاط آخر 7 أيام (مستندات / أسئلة AI)',
                style: TextStyle(fontWeight: FontWeight.bold),
              ),
              for (final d in (analytics!['last7Days'] as List?) ?? const [])
                ListTile(
                  dense: true,
                  title: Text((d['day'] ?? '') as String),
                  trailing: Text(
                    'مستندات: ${d['documents'] ?? 0} · AI: ${d['aiQuestions'] ?? 0}',
                  ),
                ),
              const SizedBox(height: 10),
              const Text(
                'أكثر موديلات الذكاء الاصطناعي استخدامًا',
                style: TextStyle(fontWeight: FontWeight.bold),
              ),
              for (final m in (analytics!['aiByModel'] as List?) ?? const [])
                ListTile(
                  dense: true,
                  title: Text((m['model'] ?? '') as String),
                  trailing: Text('${m['count'] ?? 0}'),
                ),
            ],
          ],
          const SizedBox(height: 72),
        ],
      ),
    ),
  );
}
