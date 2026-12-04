import 'dart:typed_data';

import 'package:flutter/foundation.dart' show TargetPlatform, defaultTargetPlatform;
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import 'local_document_experiment.dart';
import 'request_error.dart';
import 'v2_panels.dart';

typedef DoctorJson = Future<dynamic> Function(String path, {Object? body});
typedef DoctorBinary = Future<void> Function(String path, Uint8List bytes, String type);

class DoctorPanel extends StatefulWidget {
  const DoctorPanel({
    super.key,
    required this.request,
    required this.uploadBinary,
    this.fetchRaw,
  });

  final DoctorJson request;
  final DoctorBinary uploadBinary;
  final V2Raw? fetchRaw;

  @override
  State<DoctorPanel> createState() => _DoctorPanelState();
}

class _DoctorPanelState extends State<DoctorPanel> {
  final picker = ImagePicker();
  bool busy = false;
  String? error;
  String? notice;
  List<dynamic> memberships = [];
  List<dynamic> submissions = [];
  List<String> providers = ['manual'];
  String? companyId;
  String searchText = '';
  List<dynamic> patients = [];
  Map<String, dynamic>? selectedPatient;

  String uploadKind = 'LAB_REPORT';
  String defaultProvider = 'manual';
  String uploadProvider = 'manual';
  bool userChangedProvider = false;
  bool consent = false;
  String uploadTitle = '';
  String uploadNote = '';
  Uint8List? pendingImage;
  String pendingMimeType = 'image/jpeg';

  String clinicQrCode = '';
  Map<String, dynamic>? clinicSummary;
  String checkDrugName = '';
  String checkDrugDose = '';
  Map<String, dynamic>? drugCheckResult;
  List<dynamic> reviewRequests = [];

  String entryKind = 'MEDICATION';
  String entryTitle = '';
  String entryDose = '';
  String entryStrength = '';
  String entryFreq = '';
  String entryValue = '';
  String entryUnit = '';
  String entryNote = '';

  @override
  void initState() {
    super.initState();
    Future.microtask(() {
      if (mounted) loadWorkspace();
    });
  }

  Future<void> run(Future<void> Function() action) async {
    if (busy) return;
    setState(() {
      busy = true;
      error = null;
      notice = null;
    });
    try {
      await action();
    } on RequestError catch (e) {
      if (mounted) setState(() => error = e.message);
    } catch (_) {
      if (mounted) setState(() => error = 'تعذّر إتمام الطلب. حاول مرة أخرى.');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> _fetchWorkspace() async {
    final results = await Future.wait([
      widget.request('/doctor/workspace'),
      widget.request('/doctor/review-requests').catchError((_) => <dynamic>[]),
    ]);
    final res = results[0] as Map<String, dynamic>;
    final reqs = (results[1] as List?) ?? [];
    if (!mounted) return;
    final list = (res['memberships'] as List?) ?? [];
    final provs = ((res['providers'] as List?) ?? ['manual'])
        .map((e) => e.toString())
        .toList();
    final safeProviders = provs.isEmpty ? ['manual'] : provs;
    final rawDefault = res['defaultProvider']?.toString();
    final resolvedDefault =
        rawDefault != null && safeProviders.contains(rawDefault)
        ? rawDefault
        : (safeProviders.firstWhere(
            (p) => p != 'manual',
            orElse: () => 'manual',
          ));
    setState(() {
      memberships = list;
      submissions = (res['submissions'] as List?) ?? [];
      reviewRequests = reqs;
      providers = safeProviders;
      defaultProvider = resolvedDefault;
      if (companyId == null && list.isNotEmpty) {
        companyId = list.first['companyId'] as String?;
      }
      if (!userChangedProvider || !providers.contains(uploadProvider)) {
        uploadProvider = resolvedDefault;
        consent =
            resolvedDefault == 'gemini' ||
            resolvedDefault == 'openai' ||
            resolvedDefault == 'claude';
        userChangedProvider = false;
      }
    });
  }

  Future<void> loadWorkspace() => run(_fetchWorkspace);

  Future<void> searchPatients() async {
    final q = searchText.trim();
    if (q.length < 2) {
      setState(() => error = 'اكتب حرفين على الأقل للبحث عن المريض.');
      return;
    }
    await run(() async {
      final query = Uri(queryParameters: {'q': q}).query;
      final res = await widget.request('/doctor/patients/search?$query') as List<dynamic>;
      if (mounted) setState(() => patients = res);
    });
  }

  Future<void> pickImage(ImageSource source) async {
    final file = await picker.pickImage(
      source: source,
      maxWidth: 2400,
      maxHeight: 2400,
      imageQuality: 90,
      requestFullMetadata: false,
    );
    if (file == null) return;
    if (await file.length() > 6 * 1024 * 1024) {
      if (mounted) setState(() => error = 'حجم الصورة يتجاوز 6 ميجابايت.');
      return;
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
    if (mounted) {
      setState(() {
        pendingImage = bytes;
        pendingMimeType = 'application/pdf';
      });
    }
  }

  Future<void> openClinicQr() async {
    final code = clinicQrCode.trim();
    if (code.length < 20) {
      setState(() => error = 'أدخل كود QR العيادة المؤقت من المريض.');
      return;
    }
    await run(() async {
      final res =
          await widget.request('/doctor/clinic-qr/open', body: {'token': code})
              as Map<String, dynamic>;
      if (mounted) {
        setState(() {
          clinicSummary = res;
          if (res['patient'] is Map) {
            selectedPatient = Map<String, dynamic>.from(res['patient'] as Map);
            drugCheckResult = null;
          }
          clinicQrCode = '';
          notice = 'تم فتح ملخص المريض المؤقت بنجاح.';
        });
      }
    });
  }

  Future<void> runDrugCheck() async {
    final p = selectedPatient;
    if (p == null) return;
    await run(() async {
      final res =
          await widget.request(
                '/doctor/patients/${p['id']}/drug-interactions',
                body: {
                  if (checkDrugName.trim().isNotEmpty)
                    'candidateDrug': checkDrugName.trim(),
                  if (checkDrugDose.trim().isNotEmpty)
                    'candidateDose': checkDrugDose.trim(),
                },
              )
              as Map<String, dynamic>;
      if (mounted) setState(() => drugCheckResult = res);
    });
  }

  Future<void> openDoctorReplyDialog(Map<String, dynamic> req) async {
    String status = 'VERIFIED';
    String replyText = (req['reviewerNote'] ?? '').toString();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialog) => AlertDialog(
          title: Text('رد الطبيب: ${req['title']}'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                DropdownButtonFormField<String>(
                  initialValue: status,
                  decoration: const InputDecoration(labelText: 'حالة المراجعة'),
                  items: const [
                    DropdownMenuItem(
                      value: 'VERIFIED',
                      child: Text('اعتماد طبي ✓'),
                    ),
                    DropdownMenuItem(
                      value: 'NEEDS_CLARIFICATION',
                      child: Text('طلب توضيح من العميل'),
                    ),
                    DropdownMenuItem(value: 'CLOSED', child: Text('إغلاق')),
                  ],
                  onChanged: (v) => setDialog(() => status = v ?? 'VERIFIED'),
                ),
                TextFormField(
                  initialValue: replyText,
                  onChanged: (v) => replyText = v,
                  maxLines: 3,
                  decoration: const InputDecoration(
                    labelText: 'الرأي الطبي وملاحظاتك للعميل',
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
              child: const Text('إرسال الرد'),
            ),
          ],
        ),
      ),
    );
    if (ok != true || replyText.trim().length < 2) return;
    await run(() async {
      await widget.request(
        '/doctor/review-requests/${req['id']}/respond',
        body: {'status': status, 'reviewerNote': replyText.trim()},
      );
      await _fetchWorkspace();
      if (mounted) setState(() => notice = 'تم إرسال ردك الطبي وإشعار العميل.');
    });
  }

  Future<void> submitImage() async {
    final p = selectedPatient;
    final img = pendingImage;
    if (p == null || img == null || companyId == null) return;
    final external =
        uploadProvider == 'gemini' || uploadProvider == 'openai' || uploadProvider == 'claude';
    if (external && !consent) {
      setState(() => error = 'وافق على إرسال الصورة لمزوّد القراءة الذكية أولًا.');
      return;
    }
    await run(() async {
      final params = <String, String>{
        'companyId': companyId!,
        'kind': uploadKind,
        'provider': uploadProvider,
        if (external) 'consent': '1',
        if (uploadTitle.trim().isNotEmpty) 'title': uploadTitle.trim(),
        if (uploadNote.trim().isNotEmpty) 'note': uploadNote.trim(),
      };
      final query = Uri(queryParameters: params).query;
      await widget.uploadBinary(
        '/doctor/patients/${p['id']}/documents?$query',
        img,
        pendingMimeType,
      );
      await _fetchWorkspace();
      if (mounted) {
        setState(() {
          pendingImage = null;
          uploadProvider = defaultProvider;
          userChangedProvider = false;
          consent =
              defaultProvider == 'gemini' ||
              defaultProvider == 'openai' ||
              defaultProvider == 'claude';
          notice = 'تم إرسال التقرير إلى حساب المريض بنجاح.';
        });
      }
    });
  }

  Future<void> submitManualEntry() async {
    final p = selectedPatient;
    if (p == null || companyId == null) return;
    if (entryTitle.trim().isEmpty) {
      setState(() => error = 'أدخل اسم الدواء أو التحليل أو التشخيص.');
      return;
    }
    final details = <String, String?>{
      if (entryKind == 'MEDICATION') ...{
        if (entryStrength.trim().isNotEmpty) 'strength': entryStrength.trim(),
        if (entryDose.trim().isNotEmpty) 'dose': entryDose.trim(),
        if (entryFreq.trim().isNotEmpty) 'frequency': entryFreq.trim(),
      },
      if (entryKind == 'LAB_RESULT') ...{
        if (entryValue.trim().isNotEmpty) 'value': entryValue.trim(),
        if (entryUnit.trim().isNotEmpty) 'unit': entryUnit.trim(),
      },
      if (entryNote.trim().isNotEmpty) 'note': entryNote.trim(),
    };
    await run(() async {
      await widget.request(
        '/doctor/patients/${p['id']}/entries',
        body: {
          'companyId': companyId,
          'kind': entryKind,
          'title': entryTitle.trim(),
          'details': details,
          if (entryNote.trim().isNotEmpty) 'note': entryNote.trim(),
        },
      );
      await _fetchWorkspace();
      if (mounted) {
        setState(() {
          entryTitle = '';
          entryDose = '';
          entryStrength = '';
          entryFreq = '';
          entryValue = '';
          entryUnit = '';
          entryNote = '';
          notice = 'تمت إضافة البند الطبي إلى سجل المريض بنجاح.';
        });
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final external =
        uploadProvider == 'gemini' || uploadProvider == 'openai' || uploadProvider == 'claude';
    return Scaffold(
      appBar: AppBar(
        title: const Text('بوابة الطبيب والمستشفى'),
        actions: [
          IconButton(
            tooltip: 'تحديث',
            onPressed: busy ? null : loadWorkspace,
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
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
            if (memberships.isNotEmpty)
              DropdownButtonFormField<String>(
                initialValue: companyId,
                decoration: const InputDecoration(labelText: 'المستشفى / الجهة'),
                items: [
                  for (final m in memberships)
                    DropdownMenuItem<String>(
                      value: m['companyId'] as String,
                      child: Text(
                        '${m['companyName']} (${m['companyType'] == 'HOSPITAL' ? 'مستشفى' : 'شركة'})',
                      ),
                    ),
                ],
                onChanged: busy ? null : (v) => setState(() => companyId = v),
              ),
            const SizedBox(height: 12),
            Text(
              'فتح ملف مريض مؤقت عبر كود/QR العيادة (15 دقيقة)',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            Row(
              children: [
                Expanded(
                  child: TextFormField(
                    key: ValueKey('cqr-${clinicSummary != null}'),
                    initialValue: clinicQrCode,
                    onChanged: (v) => clinicQrCode = v,
                    textDirection: TextDirection.ltr,
                    decoration: const InputDecoration(
                      labelText: 'أدخل كود QR العيادة من المريض',
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                FilledButton.tonal(
                  onPressed: busy ? null : openClinicQr,
                  child: const Text('فتح'),
                ),
              ],
            ),
            if (clinicSummary != null)
              Card(
                color: const Color(0xfff0f5fc),
                child: Padding(
                  padding: const EdgeInsets.all(10),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'ملخص المريض: ${((clinicSummary!['patient'] as Map?)?['displayName'] ?? (clinicSummary!['patient'] as Map?)?['email'] ?? '')}',
                        style: const TextStyle(fontWeight: FontWeight.bold),
                      ),
                      Text(
                        'الحساسية: ${(((clinicSummary!['summary'] as Map?)?['allergies'] as List?) ?? []).map((e) => e['title']).join('، ')}',
                      ),
                      Text(
                        'الأدوية: ${(((clinicSummary!['summary'] as Map?)?['medications'] as List?) ?? []).map((e) => e['title']).join('، ')}',
                      ),
                    ],
                  ),
                ),
              ),
            const SizedBox(height: 12),
            Text('1. ابحث عن المريض', style: Theme.of(context).textTheme.titleMedium),
            Row(
              children: [
                Expanded(
                  child: TextFormField(
                    initialValue: searchText,
                    onChanged: (v) => searchText = v,
                    decoration: const InputDecoration(
                      labelText: 'اسم المريض أو بريده الإلكتروني',
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                FilledButton(
                  onPressed: busy ? null : searchPatients,
                  child: const Text('بحث'),
                ),
              ],
            ),
            if (selectedPatient != null)
              Card(
                child: ListTile(
                  title: Text(
                    'المريض: ${(selectedPatient!['displayName'] ?? selectedPatient!['email']) as String}',
                  ),
                  subtitle: Text((selectedPatient!['email'] ?? '') as String),
                  trailing: TextButton(
                    onPressed: () => setState(() => selectedPatient = null),
                    child: const Text('تغيير'),
                  ),
                ),
              )
            else
              for (final p in patients)
                Card(
                  child: ListTile(
                    title: Text((p['displayName'] ?? p['email']) as String),
                    subtitle: Text((p['email'] ?? '') as String),
                    trailing: const Icon(Icons.check_circle_outline),
                    onTap: () => setState(
                      () => selectedPatient = Map<String, dynamic>.from(p as Map),
                    ),
                  ),
                ),
            if (selectedPatient != null) ...[
              const Divider(height: 24),
              Text(
                '2. رفع صورة تقرير أو روشتة للمريض',
                style: Theme.of(context).textTheme.titleMedium,
              ),
              DropdownButtonFormField<String>(
                initialValue: uploadKind,
                decoration: const InputDecoration(labelText: 'نوع المستند'),
                items: const [
                  DropdownMenuItem(value: 'LAB_REPORT', child: Text('تحليل / تقرير')),
                  DropdownMenuItem(value: 'PRESCRIPTION', child: Text('روشتة طبية')),
                ],
                onChanged: busy ? null : (v) => setState(() => uploadKind = v ?? 'LAB_REPORT'),
              ),
              DropdownButtonFormField<String>(
                key: ValueKey(uploadProvider),
                initialValue: uploadProvider,
                decoration: const InputDecoration(labelText: 'طريقة القراءة'),
                items: [
                  for (final pr in providers)
                    DropdownMenuItem(
                      value: pr,
                      child: Text(switch (pr) {
                        'gemini' => 'Google Gemini',
                        'openai' => 'OpenAI (ChatGPT)',
                        'claude' => 'Claude (Anthropic)',
                        'local' => 'موديل محلي',
                        _ => 'إدخال / مراجعة يدوية',
                      }),
                    ),
                ],
                onChanged: busy
                    ? null
                    : (v) => setState(() {
                        final next = v ?? 'manual';
                        uploadProvider = next;
                        userChangedProvider = true;
                        consent =
                            next == 'gemini' ||
                            next == 'openai' ||
                            next == 'claude';
                      }),
              ),
              TextFormField(
                initialValue: uploadTitle,
                onChanged: (v) => uploadTitle = v,
                decoration: const InputDecoration(labelText: 'عنوان التقرير (اختياري)'),
              ),
              TextFormField(
                initialValue: uploadNote,
                onChanged: (v) => uploadNote = v,
                decoration: const InputDecoration(labelText: 'ملاحظة للمريض (اختياري)'),
              ),
              if (external)
                CheckboxListTile(
                  value: consent,
                  contentPadding: EdgeInsets.zero,
                  title: const Text('أوافق على إرسال الصورة لمزوّد القراءة الذكية'),
                  onChanged: (v) => setState(() => consent = v ?? false),
                ),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  OutlinedButton(
                    onPressed: busy ? null : () => pickImage(ImageSource.camera),
                    child: const Text('الكاميرا'),
                  ),
                  OutlinedButton(
                    onPressed: busy ? null : () => pickImage(ImageSource.gallery),
                    child: const Text('المعرض'),
                  ),
                  if (defaultTargetPlatform == TargetPlatform.android)
                    OutlinedButton(
                      onPressed: busy ? null : () => run(pickPdf),
                      child: const Text('ملف PDF'),
                    ),
                  FilledButton(
                    onPressed: busy || pendingImage == null || (external && !consent)
                        ? null
                        : submitImage,
                    child: const Text('إرسال للمريض'),
                  ),
                ],
              ),
              if (pendingImage != null)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: pendingMimeType == 'application/pdf'
                      ? const ListTile(
                          leading: Icon(Icons.picture_as_pdf),
                          title: Text('تم اختيار ملف PDF جاهز للإرسال'),
                        )
                      : Image.memory(pendingImage!, height: 110, fit: BoxFit.contain),
                ),
              const Divider(height: 24),
              Text(
                'أو: إدخال دواء / نتيجة تحليل يدويًا للمريض',
                style: Theme.of(context).textTheme.titleMedium,
              ),
              DropdownButtonFormField<String>(
                initialValue: entryKind,
                decoration: const InputDecoration(labelText: 'نوع البند'),
                items: const [
                  DropdownMenuItem(value: 'MEDICATION', child: Text('دواء / روشتة')),
                  DropdownMenuItem(value: 'LAB_RESULT', child: Text('نتيجة تحليل')),
                  DropdownMenuItem(value: 'CONDITION', child: Text('تشخيص / حالة')),
                  DropdownMenuItem(value: 'ALLERGY', child: Text('حساسية')),
                ],
                onChanged: busy ? null : (v) => setState(() => entryKind = v ?? 'MEDICATION'),
              ),
              TextFormField(
                key: ValueKey('et-$entryKind-${submissions.length}'),
                initialValue: entryTitle,
                onChanged: (v) => entryTitle = v,
                decoration: const InputDecoration(labelText: 'الاسم / العنوان'),
              ),
              if (entryKind == 'MEDICATION') ...[
                TextFormField(
                  initialValue: entryStrength,
                  onChanged: (v) => entryStrength = v,
                  decoration: const InputDecoration(labelText: 'التركيز (اختياري)'),
                ),
                TextFormField(
                  initialValue: entryDose,
                  onChanged: (v) => entryDose = v,
                  decoration: const InputDecoration(labelText: 'الجرعة (اختياري)'),
                ),
                TextFormField(
                  initialValue: entryFreq,
                  onChanged: (v) => entryFreq = v,
                  decoration: const InputDecoration(labelText: 'التكرار (اختياري)'),
                ),
              ],
              if (entryKind == 'LAB_RESULT') ...[
                TextFormField(
                  initialValue: entryValue,
                  onChanged: (v) => entryValue = v,
                  decoration: const InputDecoration(labelText: 'القيمة'),
                ),
                TextFormField(
                  initialValue: entryUnit,
                  onChanged: (v) => entryUnit = v,
                  decoration: const InputDecoration(labelText: 'الوحدة'),
                ),
              ],
              TextFormField(
                initialValue: entryNote,
                onChanged: (v) => entryNote = v,
                decoration: const InputDecoration(labelText: 'ملاحظات الطبيب (اختياري)'),
              ),
              const SizedBox(height: 8),
              FilledButton(
                onPressed: busy ? null : submitManualEntry,
                child: const Text('حفظ في سجل المريض'),
              ),
              const Divider(height: 24),
              Text(
                'فحص تعارض دواء مع سجل المريض',
                style: Theme.of(context).textTheme.titleMedium,
              ),
              TextFormField(
                initialValue: checkDrugName,
                onChanged: (v) => checkDrugName = v,
                decoration: const InputDecoration(
                  labelText: 'اسم الدواء المرشّح (اختياري)',
                ),
              ),
              TextFormField(
                initialValue: checkDrugDose,
                onChanged: (v) => checkDrugDose = v,
                decoration: const InputDecoration(labelText: 'الجرعة (اختياري)'),
              ),
              const SizedBox(height: 6),
              FilledButton.tonal(
                onPressed: busy ? null : runDrugCheck,
                child: const Text('فحص التعارض الدوائي'),
              ),
              if (drugCheckResult != null) ...[
                const SizedBox(height: 6),
                Text(
                  (drugCheckResult!['summary'] ?? '') as String,
                  style: const TextStyle(fontWeight: FontWeight.bold),
                ),
                for (final w in (drugCheckResult!['warnings'] as List?) ?? const [])
                  Card(
                    child: ListTile(
                      title: Text((w['title'] ?? '') as String),
                      subtitle: Text((w['detail'] ?? '') as String),
                    ),
                  ),
              ],
            ],
            const Divider(height: 24),
            Text(
              'طلبات المراجعة الاختيارية الواردة من العملاء (${reviewRequests.length})',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            if (reviewRequests.isEmpty)
              const Text('لا توجد طلبات مراجعة اختيارية واردة حاليًا.'),
            for (final raw in reviewRequests)
              if (raw is Map)
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(10),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          (raw['title'] ?? '') as String,
                          style: const TextStyle(fontWeight: FontWeight.bold),
                        ),
                        Text(
                          'العميل: ${((raw['patient'] as Map?)?['user'] as Map?)?['displayName'] ?? ((raw['patient'] as Map?)?['user'] as Map?)?['email'] ?? ''}',
                        ),
                        if (raw['patientNotes'] != null)
                          Text('ملاحظة: ${raw['patientNotes']}'),
                        buildAiDraftCard(
                          raw['document'] is Map
                              ? Map<String, dynamic>.from(
                                  raw['document'] as Map,
                                )
                              : null,
                        ),
                        if (raw['reviewerNote'] != null)
                          Text('آخر رد: ${raw['reviewerNote']}'),
                        const SizedBox(height: 6),
                        Wrap(
                          spacing: 8,
                          children: [
                            if (raw['documentId'] != null && widget.fetchRaw != null)
                              OutlinedButton(
                                onPressed: busy
                                    ? null
                                    : () => viewBinaryDocument(
                                        context,
                                        widget.fetchRaw!,
                                        '/doctor/review-requests/${raw['id']}/document',
                                      ),
                                child: const Text('عرض الروشتة'),
                              ),
                            FilledButton(
                              onPressed: busy
                                  ? null
                                  : () => openDoctorReplyDialog(
                                      Map<String, dynamic>.from(raw),
                                    ),
                              child: const Text('إرسال الرأي الطبي'),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
            const Divider(height: 24),
            Text(
              'آخر التقارير المضافة للمرضى',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            if (submissions.isEmpty) const Text('لم تضف تقارير للمرضى بعد.'),
            for (final s in submissions)
              Card(
                child: ListTile(
                  title: Text((s['title'] ?? '') as String),
                  subtitle: Text(
                    'المريض: ${((s['patient'] as Map?)?['displayName'] ?? (s['patient'] as Map?)?['email'] ?? '')} · ${((s['company'] as Map?)?['name'] ?? '')}',
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
