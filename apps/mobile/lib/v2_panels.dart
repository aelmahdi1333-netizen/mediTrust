import 'dart:convert';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:qr_flutter/qr_flutter.dart';
import 'package:share_plus/share_plus.dart';

import 'request_error.dart';

typedef V2Json = Future<dynamic> Function(String path, {Object? body});
typedef V2Raw = Future<http.Response> Function(String path);

const _v2BrandBlue = Color(0xff163569);

String _shortDate(Object? v) {
  final s = (v ?? '').toString();
  return s.length >= 10 ? s.substring(0, 10) : (s.isEmpty ? '—' : s);
}

String _reviewTargetLabel(Object? target) => switch (target) {
  'DOCTOR' => 'طبيب / مستشفى (خيار إضافي)',
  _ => 'كول سنتر الشركة',
};

String _reviewStatusLabel(Object? status) => switch (status) {
  'SUBMITTED' => 'بانتظار المراجعة',
  'IN_REVIEW' => 'قيد المراجعة',
  'VERIFIED' => 'تمت المراجعة والاعتماد ✓',
  'NEEDS_CLARIFICATION' => 'يحتاج توضيح / صورة أوضح',
  'REFERRED_TO_DOCTOR' => 'محوّل لطبيب اختياري',
  'CLOSED' => 'مغلق',
  _ => (status ?? '—').toString(),
};

String _relationLabel(Object? rel) => switch (rel) {
  'SPOUSE' => 'الزوج / الزوجة',
  'CHILD' => 'ابن / ابنة',
  'PARENT' => 'الوالد / الوالدة',
  _ => 'قريب',
};

Future<void> viewBinaryDocument(
  BuildContext context,
  V2Raw fetchRaw,
  String path, {
  String fallbackName = 'document.pdf',
}) async {
  final res = await fetchRaw(path);
  if (!context.mounted) return;
  final ct = (res.headers['content-type'] ?? '').toLowerCase();
  if (ct.contains('pdf')) {
    await SharePlus.instance.share(
      ShareParams(
        files: [XFile.fromData(res.bodyBytes, mimeType: 'application/pdf')],
        fileNameOverrides: [fallbackName],
      ),
    );
    return;
  }
  await showDialog<void>(
    context: context,
    builder: (_) => Dialog(
      child: InteractiveViewer(child: Image.memory(res.bodyBytes)),
    ),
  );
}

Widget buildAiDraftCard(Map<String, dynamic>? doc) {
  if (doc == null) return const SizedBox.shrink();
  final draft = doc['draft'] as Map?;
  final rows = (draft?['rows'] as List?) ?? const [];
  return Container(
    width: double.infinity,
    margin: const EdgeInsets.only(top: 8),
    padding: const EdgeInsets.all(10),
    decoration: BoxDecoration(
      color: const Color(0xfff1f5f9),
      borderRadius: BorderRadius.circular(8),
      border: Border.all(color: const Color(0xffcbd5e1)),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'المراجعة الأولية بواسطة الموديل (${doc['provider'] ?? 'يدوي'})',
          style: const TextStyle(
            fontWeight: FontWeight.bold,
            color: _v2BrandBlue,
            fontSize: 12,
          ),
        ),
        const SizedBox(height: 4),
        if (rows.isEmpty)
          const Text(
            'لا توجد بنود مستخرجة تلقائيًا — راجع الملف الأصلي.',
            style: TextStyle(fontSize: 12),
          )
        else
          for (final raw in rows)
            if (raw is Map)
              Padding(
                padding: const EdgeInsets.only(bottom: 2),
                child: Text(
                  '• ${raw['title'] ?? 'بند'}${raw['details'] is Map && (raw['details'] as Map).values.any((v) => v != null && v.toString().isNotEmpty) ? ' — ${(raw['details'] as Map).values.where((v) => v != null && v.toString().isNotEmpty).join(' · ')}' : ''}',
                  style: const TextStyle(fontSize: 12),
                ),
              ),
      ],
    ),
  );
}

// ==================== 1. NOTIFICATIONS PAGE ====================
class NotificationsPage extends StatefulWidget {
  const NotificationsPage({super.key, required this.request});
  final V2Json request;

  @override
  State<NotificationsPage> createState() => _NotificationsPageState();
}

String _defaultNotificationTarget(dynamic kind) {
  switch (kind?.toString()) {
    case 'DOCTOR_REPORT':
    case 'SHARED_DOCUMENT':
      return 'documents';
    case 'REVIEW_UPDATE':
      return 'reviews';
    case 'QUOTA_UPDATE':
      return 'support';
    case 'TASK_REMINDER':
      return 'tasks';
    default:
      return 'overview';
  }
}

class _NotificationsPageState extends State<NotificationsPage> {
  bool busy = true;
  String? error;
  List<dynamic> items = [];
  List<dynamic> upcomingTasks = [];
  List<dynamic> dueNowTasks = [];

  @override
  void initState() {
    super.initState();
    Future.microtask(load);
  }

  Future<void> load() async {
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final res =
          await widget.request('/me/notifications') as Map<String, dynamic>;
      if (!mounted) return;
      setState(() {
        items = (res['items'] as List?) ?? [];
        upcomingTasks = (res['upcomingTasks'] as List?) ?? [];
        dueNowTasks = (res['dueNowTasks'] as List?) ?? [];
      });
    } on RequestError catch (e) {
      if (mounted) setState(() => error = e.message);
    } catch (_) {
      if (mounted) setState(() => error = 'تعذّر تحميل الإشعارات.');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> markAllRead() async {
    await widget.request('/me/notifications/read-all', body: {});
    await load();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: const Text('الإشعارات والتذكيرات'),
      actions: [
        TextButton(
          onPressed: busy ? null : markAllRead,
          child: const Text('قراءة الكل'),
        ),
      ],
    ),
    body: SafeArea(
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (busy) const LinearProgressIndicator(),
          if (error != null)
            Text(
              error!,
              style: TextStyle(color: Theme.of(context).colorScheme.error),
            ),
          if (dueNowTasks.isNotEmpty) ...[
            const Text(
              '⏰ حان موعدها الآن',
              style: TextStyle(
                fontWeight: FontWeight.bold,
                color: Color(0xffb42318),
              ),
            ),
            const SizedBox(height: 6),
            for (final t in dueNowTasks)
              Card(
                color: const Color(0xfffef3f2),
                child: ListTile(
                  leading: const Icon(Icons.alarm, color: Color(0xffb42318)),
                  title: Text(
                    (t['title'] ?? '') as String,
                    style: const TextStyle(fontWeight: FontWeight.bold),
                  ),
                  subtitle: Text(
                    DateTime.parse(t['dueAt'] as String)
                        .toLocal()
                        .toString()
                        .substring(0, 16),
                  ),
                  trailing: FilledButton.tonal(
                    onPressed: busy
                        ? null
                        : () async {
                            await widget.request(
                              '/me/tasks/${t['id']}/state',
                              body: {'completed': true},
                            );
                            await load();
                          },
                    child: const Text('تم ✓'),
                  ),
                  onTap: () => Navigator.pop(context, 'tasks'),
                ),
              ),
            const Divider(height: 20),
          ],
          if (upcomingTasks.isNotEmpty) ...[
            const Text(
              'مواعيد وأدوية خلال 48 ساعة القادمة',
              style: TextStyle(
                fontWeight: FontWeight.bold,
                color: _v2BrandBlue,
              ),
            ),
            const SizedBox(height: 6),
            for (final t in upcomingTasks)
              Card(
                color: const Color(0xfff0f5fc),
                child: ListTile(
                  leading: const Icon(Icons.schedule, color: _v2BrandBlue),
                  title: Text((t['title'] ?? '') as String),
                  subtitle: Text(
                    DateTime.parse(t['dueAt'] as String)
                        .toLocal()
                        .toString()
                        .substring(0, 16),
                  ),
                  trailing: const Icon(Icons.chevron_left, color: _v2BrandBlue),
                  onTap: () => Navigator.pop(context, 'tasks'),
                ),
              ),
            const Divider(height: 20),
          ],
          if (!busy && items.isEmpty && upcomingTasks.isEmpty)
            const Center(
              child: Padding(
                padding: EdgeInsets.all(24),
                child: Text('لا توجد إشعارات جديدة حاليًا.'),
              ),
            ),
          for (final n in items)
            Card(
              color: n['readAt'] == null ? const Color(0xffedf3fc) : null,
              child: ListTile(
                title: Text(
                  (n['title'] ?? '') as String,
                  style: TextStyle(
                    fontWeight: n['readAt'] == null
                        ? FontWeight.bold
                        : FontWeight.normal,
                  ),
                ),
                subtitle: Text('${n['body'] ?? ''}\n${_shortDate(n['createdAt'])}'),
                isThreeLine: true,
                trailing: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (n['readAt'] == null)
                      const Padding(
                        padding: EdgeInsetsDirectional.only(end: 6),
                        child: Icon(Icons.circle, size: 10, color: _v2BrandBlue),
                      ),
                    const Icon(Icons.chevron_left, color: _v2BrandBlue),
                  ],
                ),
                onTap: () async {
                  if (n['readAt'] == null) {
                    await widget.request(
                      '/me/notifications/${n['id']}/read',
                      body: {},
                    );
                  }
                  if (!context.mounted) return;
                  final target =
                      (n['targetPage'] as String?) ??
                      _defaultNotificationTarget(n['kind']);
                  Navigator.pop(context, target);
                },
              ),
            ),
        ],
      ),
    ),
  );
}

// ==================== 2. LAB TRENDS & DRUG INTERACTIONS ====================
class _TrendChartPainter extends CustomPainter {
  _TrendChartPainter({
    required this.values,
    required this.statuses,
    this.minRef,
    this.maxRef,
  });

  final List<double> values;
  final List<String> statuses;
  final double? minRef;
  final double? maxRef;

  @override
  void paint(Canvas canvas, Size size) {
    if (values.isEmpty) return;
    const padX = 24.0;
    const padY = 18.0;
    var minV = values.reduce(math.min);
    var maxV = values.reduce(math.max);
    if (minRef != null) minV = math.min(minV, minRef!);
    if (maxRef != null) maxV = math.max(maxV, maxRef!);
    if (minV == maxV) {
      minV -= 1;
      maxV += 1;
    }
    final span = maxV - minV;
    double xOf(int i) => values.length == 1
        ? size.width / 2
        : padX + (i / (values.length - 1)) * (size.width - padX * 2);
    double yOf(double v) =>
        size.height - padY - ((v - minV) / span) * (size.height - padY * 2);

    if (minRef != null && maxRef != null) {
      final bandTop = yOf(maxRef!);
      final bandBottom = yOf(minRef!);
      canvas.drawRect(
        Rect.fromLTRB(padX, bandTop, size.width - padX, bandBottom),
        Paint()..color = const Color(0xffdcfce7).withValues(alpha: 0.7),
      );
    }

    canvas.drawLine(
      Offset(padX, size.height - padY),
      Offset(size.width - padX, size.height - padY),
      Paint()
        ..color = const Color(0xffcbd5e1)
        ..strokeWidth = 1,
    );

    if (values.length > 1) {
      final path = Path();
      for (var i = 0; i < values.length; i++) {
        final pt = Offset(xOf(i), yOf(values[i]));
        if (i == 0) {
          path.moveTo(pt.dx, pt.dy);
        } else {
          path.lineTo(pt.dx, pt.dy);
        }
      }
      canvas.drawPath(
        path,
        Paint()
          ..color = _v2BrandBlue
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2.5,
      );
    }

    for (var i = 0; i < values.length; i++) {
      final center = Offset(xOf(i), yOf(values[i]));
      final st = i < statuses.length ? statuses[i] : 'UNKNOWN';
      final color = st == 'HIGH'
          ? const Color(0xffdc2626)
          : st == 'LOW'
          ? const Color(0xffd97706)
          : _v2BrandBlue;
      canvas.drawCircle(center, 5, Paint()..color = color);
    }
  }

  @override
  bool shouldRepaint(covariant _TrendChartPainter oldDelegate) =>
      oldDelegate.values != values || oldDelegate.statuses != statuses;
}

class LabTrendsAndInteractionsPage extends StatefulWidget {
  const LabTrendsAndInteractionsPage({super.key, required this.request});
  final V2Json request;

  @override
  State<LabTrendsAndInteractionsPage> createState() =>
      _LabTrendsAndInteractionsPageState();
}

class _LabTrendsAndInteractionsPageState
    extends State<LabTrendsAndInteractionsPage> {
  bool loadingTrends = true;
  bool checking = false;
  List<dynamic> series = [];
  String candidateDrug = '';
  String candidateDose = '';
  Map<String, dynamic>? interactionResult;
  String? error;

  @override
  void initState() {
    super.initState();
    Future.microtask(loadTrends);
  }

  Future<void> loadTrends() async {
    setState(() {
      loadingTrends = true;
      error = null;
    });
    try {
      final res = await widget.request('/me/lab-trends') as Map<String, dynamic>;
      if (mounted) setState(() => series = (res['series'] as List?) ?? []);
    } on RequestError catch (e) {
      if (mounted) setState(() => error = e.message);
    } catch (_) {
      if (mounted) setState(() => error = 'تعذّر تحميل اتجاهات التحاليل.');
    } finally {
      if (mounted) setState(() => loadingTrends = false);
    }
  }

  Future<void> checkDrugs() async {
    if (checking) return;
    setState(() {
      checking = true;
      error = null;
    });
    try {
      final res =
          await widget.request(
                '/me/drug-interactions',
                body: {
                  if (candidateDrug.trim().isNotEmpty)
                    'candidateDrug': candidateDrug.trim(),
                  if (candidateDose.trim().isNotEmpty)
                    'candidateDose': candidateDose.trim(),
                },
              )
              as Map<String, dynamic>;
      if (mounted) setState(() => interactionResult = res);
    } on RequestError catch (e) {
      if (mounted) setState(() => error = e.message);
    } catch (_) {
      if (mounted) setState(() => error = 'تعذّر فحص التعارضات.');
    } finally {
      if (mounted) setState(() => checking = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('تحليل النتائج والتعارضات')),
    body: SafeArea(
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (error != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: Text(
                error!,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            ),
          Text(
            'فحص تعارض الأدوية والحساسية',
            style: Theme.of(context).textTheme.titleMedium,
          ),
          const SizedBox(height: 6),
          TextFormField(
            initialValue: candidateDrug,
            onChanged: (v) => candidateDrug = v,
            decoration: const InputDecoration(
              labelText: 'دواء جديد تريد فحصه (اختياري)',
              hintText: 'مثال: Aspirin أو Augmentin',
            ),
          ),
          TextFormField(
            initialValue: candidateDose,
            onChanged: (v) => candidateDose = v,
            decoration: const InputDecoration(labelText: 'الجرعة (اختياري)'),
          ),
          const SizedBox(height: 8),
          FilledButton.icon(
            onPressed: checking ? null : checkDrugs,
            icon: const Icon(Icons.health_and_safety_outlined),
            label: Text(checking ? 'جاري الفحص…' : 'فحص التعارضات الآن'),
          ),
          if (interactionResult != null) ...[
            const SizedBox(height: 10),
            Text(
              (interactionResult!['summary'] ?? '') as String,
              style: const TextStyle(fontWeight: FontWeight.bold),
            ),
            for (final w in (interactionResult!['warnings'] as List?) ?? const [])
              Card(
                color: w['severity'] == 'HIGH'
                    ? const Color(0xfffef2f2)
                    : const Color(0xfffffbeb),
                child: ListTile(
                  title: Text((w['title'] ?? '') as String),
                  subtitle: Text(
                    '${w['detail'] ?? ''}${w['recommendation'] != null ? '\nالتوصية: ${w['recommendation']}' : ''}',
                  ),
                ),
              ),
            Text(
              (interactionResult!['disclaimer'] ?? '') as String,
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ],
          const Divider(height: 28),
          Text(
            'تطور نتائج التحاليل',
            style: Theme.of(context).textTheme.titleMedium,
          ),
          const SizedBox(height: 8),
          if (loadingTrends) const LinearProgressIndicator(),
          if (!loadingTrends && series.isEmpty)
            const Text('لا توجد نتائج تحاليل رقمية معتمدة لعرضها بعد.'),
          for (final s in series)
            if (s is Map) _buildSeriesCard(s),
        ],
      ),
    ),
  );

  Widget _buildSeriesCard(Map s) {
    final pts = (s['points'] as List?) ?? const [];
    final values = pts
        .map((p) => (p['value'] as num).toDouble())
        .toList(growable: false);
    final statuses = pts
        .map((p) => (p['status'] ?? 'UNKNOWN').toString())
        .toList(growable: false);
    final range = s['range'] as Map?;
    final latest = pts.isNotEmpty ? pts.last as Map : null;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Text(
                    (s['testName'] ?? '') as String,
                    style: const TextStyle(fontWeight: FontWeight.bold),
                  ),
                ),
                if (latest != null)
                  Text(
                    '${latest['value']} ${s['unit'] ?? latest['unit'] ?? ''}',
                    style: const TextStyle(
                      fontWeight: FontWeight.bold,
                      color: _v2BrandBlue,
                    ),
                  ),
              ],
            ),
            if (s['rangeText'] != null)
              Text(
                'المدى المرجعي: ${s['rangeText']}',
                style: const TextStyle(fontSize: 12),
              ),
            const SizedBox(height: 8),
            SizedBox(
              height: 120,
              width: double.infinity,
              child: CustomPaint(
                painter: _TrendChartPainter(
                  values: values,
                  statuses: statuses,
                  minRef: (range?['min'] as num?)?.toDouble(),
                  maxRef: (range?['max'] as num?)?.toDouble(),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

// ==================== 3. PERMANENT PRINTABLE CLINIC QR ====================
class ClinicQrSection extends StatefulWidget {
  const ClinicQrSection({super.key, required this.request});
  final V2Json request;

  @override
  State<ClinicQrSection> createState() => _ClinicQrSectionState();
}

class _ClinicQrSectionState extends State<ClinicQrSection> {
  final _clinicQrKey = GlobalKey();
  Map<String, dynamic>? pass;
  bool loading = true;
  bool busy = false;
  String? error;

  @override
  void initState() {
    super.initState();
    Future.microtask(_loadCurrent);
  }

  Future<void> _loadCurrent() async {
    try {
      final res =
          await widget.request('/me/clinic-qr') as Map<String, dynamic>;
      if (!mounted) return;
      final existing = res['pass'];
      setState(() {
        pass = res['active'] == true && existing is Map
            ? Map<String, dynamic>.from(existing)
            : null;
        loading = false;
      });
    } catch (_) {
      if (mounted) setState(() => loading = false);
    }
  }

  Future<void> generate({bool rotate = false}) async {
    if (busy) return;
    if (rotate) {
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('استبدال كود QR الثابت؟'),
          content: const Text(
            'استبدال الكود سيوقف النسخ المطبوعة السابقة فورًا وينشئ كودًا جديدًا.',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('رجوع'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('استبدال'),
            ),
          ],
        ),
      );
      if (ok != true) return;
    }
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final created =
          await widget.request(
                '/me/clinic-qr',
                body: rotate ? {'rotate': true} : {},
              )
              as Map<String, dynamic>;
      if (!mounted) return;
      setState(() => pass = created);
    } on RequestError catch (e) {
      if (mounted) setState(() => error = e.message);
    } catch (_) {
      if (mounted) setState(() => error = 'تعذّر إنشاء بطاقة QR الثابتة.');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> revoke() async {
    if (busy) return;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('إيقاف بطاقة QR الثابتة؟'),
        content: const Text(
          'سيتم إيقاف جميع النسخ المطبوعة من هذا الكود ولن يتمكن الأطباء من مسحه.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('رجوع'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('إيقاف'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    setState(() => busy = true);
    try {
      await widget.request('/me/clinic-qr/revoke', body: {});
      if (mounted) setState(() => pass = null);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final token = pass?['token'] as String?;
    final qrPayload = pass?['qrPayload'] as String?;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'بطاقة QR الثابتة للمريض (قابلة للطباعة)',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            const SizedBox(height: 4),
            const Text(
              'كود QR دائم وثابت معك لزيارات الطبيب والمستشفى يمكنك طباعته والاحتفاظ به، مع إمكانية استبداله أو إيقافه في أي وقت.',
            ),
            if (error != null)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Text(
                  error!,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              ),
            const SizedBox(height: 8),
            if (loading)
              const Center(
                child: Padding(
                  padding: EdgeInsets.all(12),
                  child: CircularProgressIndicator(),
                ),
              )
            else if (token != null && qrPayload != null) ...[
              const Center(
                child: Text(
                  '✓ كود ثابت ودائم · قابل للطباعة',
                  style: TextStyle(
                    fontWeight: FontWeight.bold,
                    color: _v2BrandBlue,
                  ),
                ),
              ),
              const SizedBox(height: 6),
              Center(
                child: RepaintBoundary(
                  key: _clinicQrKey,
                  child: ColoredBox(
                    color: Colors.white,
                    child: Padding(
                      padding: const EdgeInsets.all(12),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Text(
                            'mediTrust · بطاقة المريض للعيادة',
                            style: TextStyle(
                              color: _v2BrandBlue,
                              fontWeight: FontWeight.bold,
                              fontSize: 13,
                            ),
                          ),
                          QrImageView(
                            data: qrPayload,
                            size: 200,
                            backgroundColor: Colors.white,
                          ),
                          const Text(
                            'كود ثابت ودائم · امسحه في بوابة الطبيب',
                            style: TextStyle(
                              color: Colors.black54,
                              fontSize: 11,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 6),
              SelectableText(
                token,
                textAlign: TextAlign.center,
                textDirection: TextDirection.ltr,
              ),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 6,
                alignment: WrapAlignment.center,
                children: [
                  FilledButton.tonalIcon(
                    icon: const Icon(Icons.print_outlined, size: 18),
                    onPressed: () async {
                      final boundary =
                          _clinicQrKey.currentContext?.findRenderObject()
                              as RenderRepaintBoundary?;
                      if (boundary == null) return;
                      final image = await boundary.toImage(pixelRatio: 3);
                      final data = await image.toByteData(
                        format: ui.ImageByteFormat.png,
                      );
                      image.dispose();
                      if (data == null) return;
                      await SharePlus.instance.share(
                        ShareParams(
                          files: [
                            XFile.fromData(
                              data.buffer.asUint8List(),
                              mimeType: 'image/png',
                            ),
                          ],
                          fileNameOverrides: ['meditrust-patient-clinic-qr.png'],
                        ),
                      );
                    },
                    label: const Text('حفظ / مشاركة QR للطباعة'),
                  ),
                  OutlinedButton(
                    onPressed: () {
                      Clipboard.setData(ClipboardData(text: token));
                      ScaffoldMessenger.of(context).showSnackBar(
                        const SnackBar(content: Text('تم نسخ كود العيادة.')),
                      );
                    },
                    child: const Text('نسخ الكود'),
                  ),
                  OutlinedButton(
                    onPressed: busy ? null : () => generate(rotate: true),
                    child: const Text('استبدال الكود'),
                  ),
                  TextButton(
                    onPressed: busy ? null : revoke,
                    child: const Text('إيقاف الكود'),
                  ),
                ],
              ),
            ] else
              FilledButton.tonalIcon(
                onPressed: busy ? null : () => generate(rotate: pass != null),
                icon: const Icon(Icons.qr_code_2),
                label: Text(
                  pass != null
                      ? 'ترقية الكود القديم إلى كود ثابت للطباعة'
                      : 'إنشاء بطاقة QR ثابتة للطبيب',
                ),
              ),
          ],
        ),
      ),
    );
  }
}

// ==================== 4. PATIENT CALL CENTER & OPTIONAL DOCTOR REVIEWS ====================
class ReviewsCenterPage extends StatefulWidget {
  const ReviewsCenterPage({
    super.key,
    required this.request,
    required this.documents,
    this.initialDocumentId,
  });

  final V2Json request;
  final List<dynamic> documents;
  final String? initialDocumentId;

  @override
  State<ReviewsCenterPage> createState() => _ReviewsCenterPageState();
}

class _ReviewsCenterPageState extends State<ReviewsCenterPage> {
  bool busy = true;
  String? error;
  String? notice;
  List<dynamic> reviews = [];
  List<dynamic> hospitals = [];
  List<dynamic> doctors = [];

  String target = 'CALL_CENTER';
  String? documentId;
  String? hospitalCompanyId;
  String? doctorUserId;
  String title = '';
  String patientNotes = '';

  @override
  void initState() {
    super.initState();
    documentId = widget.initialDocumentId;
    Future.microtask(load);
  }

  Future<void> load() async {
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final results = await Future.wait([
        widget.request('/me/review-requests'),
        widget.request('/me/doctors-directory').catchError((_) => {
              'hospitals': <dynamic>[],
              'doctors': <dynamic>[],
            }),
      ]);
      if (!mounted) return;
      final dir = results[1] as Map?;
      setState(() {
        reviews = (results[0] as List?) ?? [];
        hospitals = (dir?['hospitals'] as List?) ?? [];
        doctors = (dir?['doctors'] as List?) ?? [];
      });
    } on RequestError catch (e) {
      if (mounted) setState(() => error = e.message);
    } catch (_) {
      if (mounted) setState(() => error = 'تعذّر تحميل طلبات المراجعة.');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> submit() async {
    if (title.trim().length < 2) {
      setState(() => error = 'أدخل عنوانًا واضحًا للطلب.');
      return;
    }
    setState(() {
      busy = true;
      error = null;
      notice = null;
    });
    try {
      await widget.request(
        '/me/review-requests',
        body: {
          'target': target,
          'title': title.trim(),
          if (documentId != null && documentId!.isNotEmpty)
            'documentId': documentId,
          if (target == 'DOCTOR' &&
              hospitalCompanyId != null &&
              hospitalCompanyId!.isNotEmpty)
            'hospitalCompanyId': hospitalCompanyId,
          if (target == 'DOCTOR' &&
              doctorUserId != null &&
              doctorUserId!.isNotEmpty)
            'doctorUserId': doctorUserId,
          if (patientNotes.trim().isNotEmpty)
            'patientNotes': patientNotes.trim(),
        },
      );
      title = '';
      patientNotes = '';
      documentId = null;
      await load();
      if (mounted) {
        setState(
          () => notice = target == 'DOCTOR'
              ? 'تم إرسال طلب المراجعة الاختيارية للطبيب بنجاح.'
              : 'تم إرسال الروشتة إلى كول سنتر شركتك للمراجعة بنجاح.',
        );
      }
    } on RequestError catch (e) {
      if (mounted) setState(() => error = e.message);
    } catch (_) {
      if (mounted) setState(() => error = 'تعذّر إرسال طلب المراجعة.');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final filteredDoctors = doctors
        .where(
          (d) =>
              hospitalCompanyId == null ||
              hospitalCompanyId!.isEmpty ||
              d['companyId'] == hospitalCompanyId,
        )
        .toList();
    return Scaffold(
      appBar: AppBar(title: const Text('مراجعة الكول سنتر والطبيب')),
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
                  style: const TextStyle(
                    color: _v2BrandBlue,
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
            const Text(
              'بعد المراجعة الأولية بواسطة الموديل، أرسل الروشتة لكول سنتر شركتك، أو اختر طبيبًا/مستشفى كخيار إضافي.',
            ),
            const SizedBox(height: 10),
            DropdownButtonFormField<String>(
              initialValue: target,
              decoration: const InputDecoration(labelText: 'جهة المراجعة'),
              items: const [
                DropdownMenuItem(
                  value: 'CALL_CENTER',
                  child: Text('كول سنتر شركتي (الأساسي)'),
                ),
                DropdownMenuItem(
                  value: 'DOCTOR',
                  child: Text('مراجعة اختيارية مع طبيب / مستشفى (خيار إضافي)'),
                ),
              ],
              onChanged: busy
                  ? null
                  : (v) => setState(() {
                      target = v ?? 'CALL_CENTER';
                      hospitalCompanyId = null;
                      doctorUserId = null;
                    }),
            ),
            if (target == 'DOCTOR') ...[
              DropdownButtonFormField<String?>(
                initialValue: hospitalCompanyId,
                decoration: const InputDecoration(
                  labelText: 'اختر المستشفى (اختياري)',
                ),
                items: [
                  const DropdownMenuItem<String?>(
                    value: null,
                    child: Text('أي مستشفى / طبيب متاح'),
                  ),
                  for (final h in hospitals)
                    DropdownMenuItem<String?>(
                      value: h['id'] as String,
                      child: Text((h['name'] ?? '') as String),
                    ),
                ],
                onChanged: busy
                    ? null
                    : (v) => setState(() {
                        hospitalCompanyId = v;
                        doctorUserId = null;
                      }),
              ),
              if (filteredDoctors.isNotEmpty)
                DropdownButtonFormField<String?>(
                  initialValue: doctorUserId,
                  decoration: const InputDecoration(
                    labelText: 'اختر طبيبًا (اختياري)',
                  ),
                  items: [
                    const DropdownMenuItem<String?>(
                      value: null,
                      child: Text('أي طبيب متاح'),
                    ),
                    for (final d in filteredDoctors)
                      DropdownMenuItem<String?>(
                        value: d['userId'] as String,
                        child: Text('د. ${d['name']} (${d['hospitalName']})'),
                      ),
                  ],
                  onChanged: busy
                      ? null
                      : (v) => setState(() => doctorUserId = v),
                ),
            ],
            DropdownButtonFormField<String?>(
              initialValue: widget.documents.any((d) => d['id'] == documentId)
                  ? documentId
                  : null,
              decoration: const InputDecoration(
                labelText: 'الروشتة أو التحليل المرفق (اختياري)',
              ),
              items: [
                const DropdownMenuItem<String?>(
                  value: null,
                  child: Text('بدون مستند مرفق'),
                ),
                for (final d in widget.documents)
                  DropdownMenuItem<String?>(
                    value: d['id'] as String,
                    child: Text(
                      '${d['kind'] == 'PRESCRIPTION' ? 'روشتة' : 'تحليل'} · ${_shortDate(d['createdAt'])}',
                    ),
                  ),
              ],
              onChanged: busy ? null : (v) => setState(() => documentId = v),
            ),
            TextFormField(
              key: ValueKey('rt-${reviews.length}'),
              initialValue: title,
              onChanged: (v) => title = v,
              decoration: const InputDecoration(
                labelText: 'عنوان الطلب (مثال: مراجعة روشتة الباطنة)',
              ),
            ),
            TextFormField(
              key: ValueKey('rn-${reviews.length}'),
              initialValue: patientNotes,
              onChanged: (v) => patientNotes = v,
              maxLines: 2,
              decoration: const InputDecoration(
                labelText: 'ملاحظاتك أو استفسارك (اختياري)',
              ),
            ),
            const SizedBox(height: 10),
            FilledButton.icon(
              onPressed: busy ? null : submit,
              icon: const Icon(Icons.support_agent),
              label: Text(
                target == 'DOCTOR'
                    ? 'إرسال لطلب مراجعة طبيب'
                    : 'إرسال لكول سنتر الشركة',
              ),
            ),
            const Divider(height: 28),
            Text(
              'طلبات المراجعة السابقة (${reviews.length})',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            const SizedBox(height: 8),
            if (!busy && reviews.isEmpty)
              const Text('لم ترسل أي روشتة للمراجعة بعد.'),
            for (final r in reviews)
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              (r['title'] ?? '') as String,
                              style: const TextStyle(
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ),
                          Chip(label: Text(_reviewStatusLabel(r['status']))),
                        ],
                      ),
                      Text(
                        '${_reviewTargetLabel(r['target'])} · ${_shortDate(r['createdAt'])}',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                      if (r['patientNotes'] != null)
                        Text('ملاحظتك: ${r['patientNotes']}'),
                      buildAiDraftCard(
                        r['document'] is Map
                            ? Map<String, dynamic>.from(r['document'] as Map)
                            : null,
                      ),
                      if (r['reviewerNote'] != null)
                        Container(
                          width: double.infinity,
                          margin: const EdgeInsets.only(top: 8),
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: const Color(0xffedf3fc),
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Text(
                            '${r['reviewedByRole'] == 'DOCTOR' ? 'رد الطبيب' : 'رد كول سنتر الشركة'}: ${r['reviewerNote']}',
                            style: const TextStyle(color: _v2BrandBlue),
                          ),
                        ),
                    ],
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

// ==================== 5. CALL CENTER WORKSPACE ====================
class CallCenterPanel extends StatefulWidget {
  const CallCenterPanel({
    super.key,
    required this.request,
    required this.fetchRaw,
  });

  final V2Json request;
  final V2Raw fetchRaw;

  @override
  State<CallCenterPanel> createState() => _CallCenterPanelState();
}

class _CallCenterPanelState extends State<CallCenterPanel> {
  bool busy = true;
  String? error;
  String? notice;
  Map<String, dynamic>? workspace;
  String filter = 'ALL';

  @override
  void initState() {
    super.initState();
    Future.microtask(load);
  }

  Future<void> load() async {
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final res =
          await widget.request('/call-center/workspace')
              as Map<String, dynamic>;
      if (mounted) setState(() => workspace = res);
    } on RequestError catch (e) {
      if (mounted) setState(() => error = e.message);
    } catch (_) {
      if (mounted) setState(() => error = 'تعذّر فتح بوابة الكول سنتر.');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> openDecideDialog(Map<String, dynamic> item) async {
    String status = 'VERIFIED';
    String noteText = (item['reviewerNote'] ?? '').toString();
    String? doctorRef;
    final doctors = (workspace?['doctors'] as List?) ?? const [];

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialog) => AlertDialog(
          title: Text('مراجعة: ${item['title']}'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                DropdownButtonFormField<String>(
                  initialValue: status,
                  decoration: const InputDecoration(labelText: 'نتيجة المراجعة'),
                  items: const [
                    DropdownMenuItem(
                      value: 'VERIFIED',
                      child: Text('اعتماد المراجعة ✓'),
                    ),
                    DropdownMenuItem(
                      value: 'IN_REVIEW',
                      child: Text('قيد المراجعة'),
                    ),
                    DropdownMenuItem(
                      value: 'NEEDS_CLARIFICATION',
                      child: Text('يحتاج توضيح / صورة أوضح'),
                    ),
                    DropdownMenuItem(
                      value: 'REFERRED_TO_DOCTOR',
                      child: Text('تحويل لطبيب اختياري'),
                    ),
                    DropdownMenuItem(value: 'CLOSED', child: Text('إغلاق')),
                  ],
                  onChanged: (v) => setDialog(() => status = v ?? 'VERIFIED'),
                ),
                if (status == 'REFERRED_TO_DOCTOR' && doctors.isNotEmpty)
                  DropdownButtonFormField<String?>(
                    initialValue: doctorRef,
                    decoration: const InputDecoration(
                      labelText: 'اختر الطبيب (اختياري)',
                    ),
                    items: [
                      const DropdownMenuItem<String?>(
                        value: null,
                        child: Text('أي طبيب متاح'),
                      ),
                      for (final d in doctors)
                        DropdownMenuItem<String?>(
                          value: '${d['companyId']}|${d['userId']}',
                          child: Text('د. ${d['name']} (${d['hospitalName']})'),
                        ),
                    ],
                    onChanged: (v) => setDialog(() => doctorRef = v),
                  ),
                TextFormField(
                  initialValue: noteText,
                  onChanged: (v) => noteText = v,
                  maxLines: 3,
                  decoration: const InputDecoration(
                    labelText: 'ملاحظات الكول سنتر للعميل',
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
              child: const Text('حفظ وإشعار العميل'),
            ),
          ],
        ),
      ),
    );
    if (ok != true) return;
    setState(() {
      busy = true;
      error = null;
      notice = null;
    });
    try {
      final refParts = (doctorRef ?? '').split('|');
      await widget.request(
        '/call-center/reviews/${item['id']}/decide',
        body: {
          'status': status,
          if (noteText.trim().isNotEmpty) 'reviewerNote': noteText.trim(),
          if (status == 'REFERRED_TO_DOCTOR' &&
              refParts.length == 2 &&
              refParts[0].isNotEmpty) ...{
            'referToHospitalId': refParts[0],
            'referToDoctorId': refParts[1],
          },
        },
      );
      await load();
      if (mounted) {
        setState(() => notice = 'تم حفظ رد الكول سنتر وإرسال إشعار للعميل.');
      }
    } on RequestError catch (e) {
      if (mounted) setState(() => error = e.message);
    } catch (_) {
      if (mounted) setState(() => error = 'تعذّر حفظ المراجعة.');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final counts = (workspace?['counts'] as Map?) ?? const {};
    final allItems = (workspace?['items'] as List?) ?? const [];
    final items = allItems
        .where((i) => filter == 'ALL' || i['status'] == filter)
        .toList();
    return Scaffold(
      appBar: AppBar(
        title: const Text('بوابة الكول سنتر'),
        actions: [
          IconButton(
            onPressed: busy ? null : load,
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
              Text(
                notice!,
                style: const TextStyle(
                  color: _v2BrandBlue,
                  fontWeight: FontWeight.bold,
                ),
              ),
            if (error != null)
              Text(
                error!,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                Chip(label: Text('بانتظار: ${counts['submitted'] ?? 0}')),
                Chip(label: Text('قيد المراجعة: ${counts['inReview'] ?? 0}')),
                Chip(label: Text('معتمدة: ${counts['verified'] ?? 0}')),
                Chip(
                  label: Text(
                    'محوّلة لطبيب: ${counts['referredToDoctor'] ?? 0}',
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  for (final f in const [
                    ('ALL', 'الكل'),
                    ('SUBMITTED', 'بانتظار'),
                    ('IN_REVIEW', 'قيد المراجعة'),
                    ('VERIFIED', 'معتمدة'),
                    ('NEEDS_CLARIFICATION', 'تحتاج توضيح'),
                    ('REFERRED_TO_DOCTOR', 'محوّلة لطبيب'),
                  ])
                    Padding(
                      padding: const EdgeInsets.only(left: 6),
                      child: ChoiceChip(
                        label: Text(f.$2),
                        selected: filter == f.$1,
                        onSelected: (_) => setState(() => filter = f.$1),
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(height: 10),
            if (!busy && items.isEmpty)
              const Text('لا توجد طلبات مراجعة في هذه الحالة.'),
            for (final raw in items)
              if (raw is Map)
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                (raw['title'] ?? '') as String,
                                style: const TextStyle(
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                            ),
                            Chip(
                              label: Text(_reviewStatusLabel(raw['status'])),
                            ),
                          ],
                        ),
                        Text(
                          'العميل: ${((raw['patient'] as Map?)?['user'] as Map?)?['displayName'] ?? ((raw['patient'] as Map?)?['user'] as Map?)?['email'] ?? ''}',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                        if (raw['patientNotes'] != null)
                          Text('ملاحظة العميل: ${raw['patientNotes']}'),
                        buildAiDraftCard(
                          raw['document'] is Map
                              ? Map<String, dynamic>.from(
                                  raw['document'] as Map,
                                )
                              : null,
                        ),
                        if (raw['reviewerNote'] != null)
                          Padding(
                            padding: const EdgeInsets.only(top: 6),
                            child: Text(
                              'آخر رد: ${raw['reviewerNote']}',
                              style: const TextStyle(color: _v2BrandBlue),
                            ),
                          ),
                        const SizedBox(height: 8),
                        Wrap(
                          spacing: 8,
                          children: [
                            if (raw['documentId'] != null)
                              OutlinedButton.icon(
                                onPressed: busy
                                    ? null
                                    : () => viewBinaryDocument(
                                        context,
                                        widget.fetchRaw,
                                        '/call-center/reviews/${raw['id']}/document',
                                      ),
                                icon: const Icon(Icons.visibility_outlined),
                                label: const Text('عرض الروشتة'),
                              ),
                            FilledButton.icon(
                              onPressed: busy
                                  ? null
                                  : () => openDecideDialog(
                                      Map<String, dynamic>.from(raw),
                                    ),
                              icon: const Icon(Icons.edit_note),
                              label: const Text('مراجعة والرد'),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
          ],
        ),
      ),
    );
  }
}

// ==================== 6. FAMILY DEPENDENTS + EMERGENCY QR ====================
class DependentsPage extends StatefulWidget {
  const DependentsPage({super.key, required this.request});
  final V2Json request;

  @override
  State<DependentsPage> createState() => _DependentsPageState();
}

class _DependentsPageState extends State<DependentsPage> {
  bool busy = true;
  String? error;
  List<dynamic> items = [];

  @override
  void initState() {
    super.initState();
    Future.microtask(load);
  }

  Future<void> load() async {
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final res = await widget.request('/me/dependents') as List<dynamic>;
      if (mounted) setState(() => items = res);
    } on RequestError catch (e) {
      if (mounted) setState(() => error = e.message);
    } catch (_) {
      if (mounted) setState(() => error = 'تعذّر تحميل ملفات العائلة.');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> openForm([Map<String, dynamic>? existing]) async {
    String fullName = (existing?['fullName'] ?? '').toString();
    String relation = (existing?['relation'] ?? 'CHILD').toString();
    String birthDate = (existing?['birthDate'] ?? '').toString();
    String bloodType = (existing?['bloodType'] ?? '').toString();
    String allergies = (existing?['allergies'] ?? '').toString();
    String conditions = (existing?['conditions'] ?? '').toString();
    String medications = (existing?['medications'] ?? '').toString();
    String emergencyNotes = (existing?['emergencyNotes'] ?? '').toString();

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialog) => AlertDialog(
          title: Text(existing == null ? 'إضافة فرد للعائلة' : 'تعديل الملف'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextFormField(
                  initialValue: fullName,
                  onChanged: (v) => fullName = v,
                  decoration: const InputDecoration(labelText: 'الاسم الكامل'),
                ),
                DropdownButtonFormField<String>(
                  initialValue: relation,
                  decoration: const InputDecoration(labelText: 'صلة القرابة'),
                  items: const [
                    DropdownMenuItem(value: 'SPOUSE', child: Text('الزوج / الزوجة')),
                    DropdownMenuItem(value: 'CHILD', child: Text('ابن / ابنة')),
                    DropdownMenuItem(value: 'PARENT', child: Text('الوالد / الوالدة')),
                    DropdownMenuItem(value: 'OTHER', child: Text('قريب')),
                  ],
                  onChanged: (v) => setDialog(() => relation = v ?? 'CHILD'),
                ),
                TextFormField(
                  initialValue: birthDate,
                  onChanged: (v) => birthDate = v,
                  textDirection: TextDirection.ltr,
                  decoration: const InputDecoration(
                    labelText: 'تاريخ الميلاد YYYY-MM-DD (اختياري)',
                  ),
                ),
                TextFormField(
                  initialValue: bloodType,
                  onChanged: (v) => bloodType = v,
                  textDirection: TextDirection.ltr,
                  decoration: const InputDecoration(
                    labelText: 'فصيلة الدم (مثال: O+)',
                  ),
                ),
                TextFormField(
                  initialValue: allergies,
                  onChanged: (v) => allergies = v,
                  decoration: const InputDecoration(labelText: 'الحساسية'),
                ),
                TextFormField(
                  initialValue: conditions,
                  onChanged: (v) => conditions = v,
                  decoration: const InputDecoration(labelText: 'الحالات المزمنة'),
                ),
                TextFormField(
                  initialValue: medications,
                  onChanged: (v) => medications = v,
                  decoration: const InputDecoration(labelText: 'الأدوية الحالية'),
                ),
                TextFormField(
                  initialValue: emergencyNotes,
                  onChanged: (v) => emergencyNotes = v,
                  decoration: const InputDecoration(labelText: 'ملاحظات الطوارئ'),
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
      ),
    );
    if (ok != true || fullName.trim().length < 2) return;
    final body = {
      'fullName': fullName.trim(),
      'relation': relation,
      if (RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(birthDate.trim()))
        'birthDate': birthDate.trim(),
      if (bloodType.trim().isNotEmpty) 'bloodType': bloodType.trim(),
      if (allergies.trim().isNotEmpty) 'allergies': allergies.trim(),
      if (conditions.trim().isNotEmpty) 'conditions': conditions.trim(),
      if (medications.trim().isNotEmpty) 'medications': medications.trim(),
      if (emergencyNotes.trim().isNotEmpty)
        'emergencyNotes': emergencyNotes.trim(),
    };
    setState(() => busy = true);
    try {
      await widget.request(
        existing == null
            ? '/me/dependents'
            : '/me/dependents/${existing['id']}/edit',
        body: body,
      );
      await load();
    } on RequestError catch (e) {
      if (mounted) setState(() => error = e.message);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('ملفات أفراد العائلة')),
    floatingActionButton: FloatingActionButton.extended(
      onPressed: busy ? null : () => openForm(),
      icon: const Icon(Icons.person_add_alt_1),
      label: const Text('إضافة فرد'),
    ),
    body: SafeArea(
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (busy) const LinearProgressIndicator(),
          if (error != null)
            Text(
              error!,
              style: TextStyle(color: Theme.of(context).colorScheme.error),
            ),
          if (!busy && items.isEmpty)
            const Text('أضف الزوج/الزوجة أو الأبناء مع بطاقة طوارئ QR مستقلة لكل فرد.'),
          for (final raw in items)
            if (raw is Map)
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              '${raw['fullName']} · ${_relationLabel(raw['relation'])}',
                              style: const TextStyle(
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ),
                          IconButton(
                            icon: const Icon(Icons.edit_outlined),
                            onPressed: busy
                                ? null
                                : () => openForm(
                                    Map<String, dynamic>.from(raw),
                                  ),
                          ),
                          IconButton(
                            icon: const Icon(Icons.delete_outline),
                            onPressed: busy
                                ? null
                                : () async {
                                    await widget.request(
                                      '/me/dependents/${raw['id']}/delete',
                                      body: {},
                                    );
                                    await load();
                                  },
                          ),
                        ],
                      ),
                      if (raw['bloodType'] != null)
                        Text('فصيلة الدم: ${raw['bloodType']}'),
                      if (raw['allergies'] != null)
                        Text('الحساسية: ${raw['allergies']}'),
                      if (raw['conditions'] != null)
                        Text('الحالات: ${raw['conditions']}'),
                      if (raw['medications'] != null)
                        Text('الأدوية: ${raw['medications']}'),
                      if (raw['emergencyActive'] == true &&
                          raw['emergencyUrl'] != null) ...[
                        const SizedBox(height: 8),
                        Center(
                          child: QrImageView(
                            data: raw['emergencyUrl'] as String,
                            size: 160,
                            backgroundColor: Colors.white,
                          ),
                        ),
                      ],
                      const SizedBox(height: 6),
                      Wrap(
                        spacing: 8,
                        children: [
                          FilledButton.tonal(
                            onPressed: busy
                                ? null
                                : () async {
                                    await widget.request(
                                      '/me/dependents/${raw['id']}/emergency',
                                      body: {
                                        'action': raw['emergencyActive'] == true
                                            ? 'rotate'
                                            : 'publish',
                                      },
                                    );
                                    await load();
                                  },
                            child: Text(
                              raw['emergencyActive'] == true
                                  ? 'تجديد QR الطوارئ'
                                  : 'تفعيل QR الطوارئ',
                            ),
                          ),
                          if (raw['emergencyActive'] == true)
                            TextButton(
                              onPressed: busy
                                  ? null
                                  : () async {
                                      await widget.request(
                                        '/me/dependents/${raw['id']}/emergency',
                                        body: {'action': 'revoke'},
                                      );
                                      await load();
                                    },
                              child: const Text('إيقاف QR'),
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
          const SizedBox(height: 72),
        ],
      ),
    ),
  );
}

// ==================== 7. SHARE BILINGUAL MEDICAL SUMMARY REPORT ====================
Future<void> shareMedicalSummaryReport(V2Json request) async {
  final report =
      await request('/me/medical-summary-report') as Map<String, dynamic>;
  final buf = StringBuffer()
    ..writeln('mediTrust — التقرير الطبي الشامل / Medical Summary Report')
    ..writeln(
      'المريض / Patient: ${(report['patient'] as Map?)?['name'] ?? ''} (${(report['patient'] as Map?)?['email'] ?? ''})',
    )
    ..writeln('التاريخ / Generated: ${_shortDate(report['generatedAt'])}')
    ..writeln('');

  void addSec(String title, List<dynamic> rows) {
    buf.writeln('=== $title ===');
    if (rows.isEmpty) {
      buf.writeln('- لا يوجد / None');
    } else {
      for (final r in rows) {
        if (r is Map) {
          final details = (r['details'] is Map)
              ? (r['details'] as Map).entries
                    .where((e) => e.value != null && e.value.toString().isNotEmpty)
                    .map((e) => '${e.key}: ${e.value}')
                    .join(', ')
              : '';
          buf.writeln(
            '- ${r['title']}${details.isNotEmpty ? ' ($details)' : ''} [${_shortDate(r['occurredOn'] ?? r['createdAt'])}]',
          );
        }
      }
    }
    buf.writeln('');
  }

  addSec('الحساسية / Allergies', (report['allergies'] as List?) ?? const []);
  addSec('الحالات المرضية / Conditions', (report['conditions'] as List?) ?? const []);
  addSec('الأدوية / Medications', (report['medications'] as List?) ?? const []);
  addSec('نتائج التحاليل / Lab Results', (report['labResults'] as List?) ?? const []);

  final text = buf.toString();
  await SharePlus.instance.share(
    ShareParams(
      text: text,
      files: [
        XFile.fromData(
          Uint8List.fromList(utf8.encode(text)),
          mimeType: 'text/plain',
        ),
      ],
      fileNameOverrides: ['meditrust-medical-summary.txt'],
    ),
  );
}
