import 'dart:convert';
import 'dart:math';

import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:url_launcher/url_launcher.dart';

import 'care_components.dart';
import 'care_copy.dart';
import 'care_theme.dart';

/// Lightweight Shared Contract v1 client for Flutter.
/// Uses the existing PortalApi's origin and bearer token; zero invented endpoints.
class CareApi {
  CareApi({
    required this.origin,
    required this.token,
  });

  final String origin;
  final String? token;

  Uri _uri(String path, [Map<String, String?>? query]) {
    final clean = <String, String>{};
    if (query != null) {
      for (final e in query.entries) {
        final v = e.value?.trim();
        if (v != null && v.isNotEmpty) clean[e.key] = v;
      }
    }
    return Uri.parse(origin).resolve('/v1$path').replace(
          queryParameters: clean.isEmpty ? null : clean,
        );
  }

  String? photoUrl(String path, String? photoPath) {
    if (photoPath == null || photoPath.isEmpty || origin.isEmpty) return null;
    return Uri.parse(origin).resolve('/v1$path').toString();
  }

  Future<dynamic> _request(
    String method,
    String path, {
    Map<String, String?>? query,
    Object? body,
    Map<String, String>? extraHeaders,
  }) async {
    final req = http.Request(method, _uri(path, query))
      ..followRedirects = false;
    if (token != null && token!.isNotEmpty) {
      req.headers['Authorization'] = 'Bearer $token';
    }
    if (extraHeaders != null) {
      req.headers.addAll(extraHeaders);
    }
    if (body != null) {
      req.headers['Content-Type'] = 'application/json';
      req.bodyBytes = utf8.encode(jsonEncode(body));
    }
    final client = http.Client();
    try {
      final res = await client
          .send(req)
          .then(http.Response.fromStream)
          .timeout(const Duration(seconds: 25));
      final text = utf8.decode(res.bodyBytes);
      dynamic parsed;
      try {
        parsed = text.isNotEmpty ? jsonDecode(text) : null;
      } catch (_) {
        parsed = null;
      }
      if (res.statusCode < 200 || res.statusCode >= 300) {
        final code = parsed is Map
            ? (parsed['message'] ?? parsed['error'] ?? '').toString()
            : '';
        throw Exception(
          CareCopy.errors[code] ??
              (code.isNotEmpty ? code : CareCopy.loadErrorBody),
        );
      }
      return parsed;
    } finally {
      client.close();
    }
  }

  static String newIdempotencyKey() {
    final rng = Random.secure();
    final bytes = List<int>.generate(16, (_) => rng.nextInt(256));
    return bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join();
  }

  Future<Map<String, dynamic>> home() async =>
      Map<String, dynamic>.from(await _request('GET', '/me/home') as Map);

  Future<Map<String, dynamic>> providers({
    String? q,
    String? area,
    String? type,
    String? specialtyId,
    int limit = 20,
  }) async =>
      Map<String, dynamic>.from(
        await _request(
          'GET',
          '/me/providers',
          query: {
            'q': q,
            'area': area,
            'type': type,
            'specialtyId': specialtyId,
            'limit': '$limit',
          },
        ) as Map,
      );

  Future<Map<String, dynamic>> providerDetail(String id) async =>
      Map<String, dynamic>.from(
        await _request('GET', '/me/providers/${Uri.encodeComponent(id)}') as Map,
      );

  Future<List<Map<String, dynamic>>> specialties() async {
    final res = await _request('GET', '/me/specialties') as Map;
    return _list(res['items']);
  }

  Future<Map<String, dynamic>> doctors({
    String? specialtyId,
    String? providerId,
    String? q,
    int limit = 20,
  }) async =>
      Map<String, dynamic>.from(
        await _request(
          'GET',
          '/me/doctors',
          query: {
            'specialtyId': specialtyId,
            'providerId': providerId,
            'q': q,
            'limit': '$limit',
          },
        ) as Map,
      );

  Future<Map<String, dynamic>> doctorDetail(String id) async =>
      Map<String, dynamic>.from(
        await _request('GET', '/me/doctors/${Uri.encodeComponent(id)}') as Map,
      );

  Future<List<Map<String, dynamic>>> availability(
    String doctorUserId,
    String from,
    String to,
  ) async {
    final res = await _request(
      'GET',
      '/me/doctors/${Uri.encodeComponent(doctorUserId)}/availability',
      query: {'from': from, 'to': to},
    ) as Map;
    return _list(res['days']);
  }

  Future<List<Map<String, dynamic>>> appointments({
    required String status,
    String? dependentId,
  }) async {
    final res = await _request(
      'GET',
      '/me/appointments',
      query: {'status': status, 'dependentId': dependentId},
    ) as Map;
    return _list(res['items']);
  }

  Future<Map<String, dynamic>> createAppointment({
    required String doctorUserId,
    required String slotId,
    String? dependentId,
    String? reason,
    required String idempotencyKey,
  }) async {
    final res = await _request(
      'POST',
      '/me/appointments',
      body: {
        'doctorUserId': doctorUserId,
        'slotId': slotId,
        'dependentId': (dependentId != null && dependentId.isNotEmpty)
            ? dependentId
            : null,
        'reason':
            (reason != null && reason.trim().isNotEmpty) ? reason.trim() : null,
      },
      extraHeaders: {'Idempotency-Key': idempotencyKey},
    ) as Map;
    return Map<String, dynamic>.from(res['appointment'] as Map);
  }

  Future<Map<String, dynamic>> cancelAppointment(
    String id, {
    String? reason,
  }) async =>
      Map<String, dynamic>.from(
        await _request(
          'POST',
          '/me/appointments/${Uri.encodeComponent(id)}/cancel',
          body: {
            'reason': (reason != null && reason.trim().isNotEmpty)
                ? reason.trim()
                : null,
          },
        ) as Map,
      );

  Future<Map<String, dynamic>> rescheduleAppointment(
    String id,
    String slotId,
  ) async =>
      Map<String, dynamic>.from(
        await _request(
          'POST',
          '/me/appointments/${Uri.encodeComponent(id)}/reschedule',
          body: {'slotId': slotId},
        ) as Map,
      );

  Future<List<Map<String, dynamic>>> dependents() async {
    final res = await _request('GET', '/me/dependents');
    if (res is List) return _list(res);
    if (res is Map) return _list(res['items']);
    return const [];
  }

  Future<List<Map<String, dynamic>>> documentsFiltered({
    String? providerId,
    String? dependentId,
  }) async {
    final res = await _request(
      'GET',
      '/me/documents',
      query: {'providerId': providerId, 'dependentId': dependentId},
    );
    return res is List ? _list(res) : const [];
  }

  static List<Map<String, dynamic>> _list(dynamic raw) {
    if (raw is! List) return const [];
    return raw
        .whereType<Map>()
        .map((e) => Map<String, dynamic>.from(e))
        .toList();
  }
}

String _dateParam(DateTime d) =>
    '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

/// 7.1 Home card embedded in existing tab 0 (السجل) — single GET /v1/me/home.
class CareHomeCard extends StatefulWidget {
  const CareHomeCard({
    super.key,
    required this.api,
    required this.onOpenAppointments,
    required this.onOpenDocuments,
    required this.onOpenProviders,
    required this.onOpenSpecialties,
    required this.onOpenDoctors,
  });

  final CareApi api;
  final VoidCallback onOpenAppointments;
  final VoidCallback onOpenDocuments;
  final VoidCallback onOpenProviders;
  final VoidCallback onOpenSpecialties;
  final VoidCallback onOpenDoctors;

  @override
  State<CareHomeCard> createState() => _CareHomeCardState();
}

class _CareHomeCardState extends State<CareHomeCard> {
  Map<String, dynamic>? _home;
  String? _error;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final data = await widget.api.home();
      if (mounted) setState(() => _home = data);
    } catch (e) {
      if (mounted) setState(() => _error = CareCopy.errorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const MtLoadingState();
    if (_error != null) {
      return MtErrorState(message: _error!, onRetry: _load);
    }
    final next = _home?['nextAppointment'];
    final counts = _home?['counts'] is Map
        ? Map<String, dynamic>.from(_home!['counts'] as Map)
        : const <String, dynamic>{};

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        MtSectionHead(
          label: CareCopy.homeNextAppointment,
          onViewAll: widget.onOpenAppointments,
        ),
        if (next is Map)
          MtAppointmentCard(appointment: Map<String, dynamic>.from(next))
        else
          MtEmptyState(
            icon: Icons.event_available_outlined,
            title: CareCopy.homeNoAppointmentTitle,
            body: CareCopy.homeNoAppointmentBody,
            actionLabel: CareCopy.homeBookAction,
            onAction: widget.onOpenDoctors,
          ),
        const SizedBox(height: MtTokens.space3),
        Row(
          children: [
            Expanded(
              child: MtCard(
                onTap: widget.onOpenDocuments,
                padding: const EdgeInsets.all(MtTokens.space3),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(CareCopy.homeReportsWaiting,
                        style: MtTokens.eyebrow),
                    Text(
                      '${counts['documentsReadyForReview'] ?? 0}',
                      style: MtTokens.screenTitle,
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(width: MtTokens.space2),
            Expanded(
              child: MtCard(
                onTap: widget.onOpenAppointments,
                padding: const EdgeInsets.all(MtTokens.space3),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(CareCopy.homeUpcomingCount,
                        style: MtTokens.eyebrow),
                    Text(
                      '${counts['upcomingAppointments'] ?? 0}',
                      style: MtTokens.screenTitle,
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: MtTokens.space3),
        Wrap(
          spacing: MtTokens.space2,
          runSpacing: MtTokens.space2,
          children: [
            MtButton(
              label: CareCopy.navProviders,
              variant: MtButtonVariant.secondary,
              icon: Icons.local_hospital_outlined,
              onPressed: widget.onOpenProviders,
            ),
            MtButton(
              label: CareCopy.navSpecialties,
              variant: MtButtonVariant.secondary,
              icon: Icons.grid_view_outlined,
              onPressed: widget.onOpenSpecialties,
            ),
            MtButton(
              label: CareCopy.homeBookAction,
              variant: MtButtonVariant.raised,
              icon: Icons.add_circle_outline,
              onPressed: widget.onOpenDoctors,
            ),
          ],
        ),
      ],
    );
  }
}

/// 7.2 Providers directory screen
class ProvidersScreen extends StatefulWidget {
  const ProvidersScreen({super.key, required this.api, this.activated = true});

  final CareApi api;
  final bool activated;

  @override
  State<ProvidersScreen> createState() => _ProvidersScreenState();
}

class _ProvidersScreenState extends State<ProvidersScreen> {
  final _searchCtrl = TextEditingController();
  String _type = '';
  List<Map<String, dynamic>> _items = const [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await widget.api.providers(
        q: _searchCtrl.text.trim(),
        type: _type,
      );
      if (mounted) setState(() => _items = CareApi._list(res['items']));
    } catch (e) {
      if (mounted) setState(() => _error = CareCopy.errorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) => Directionality(
        textDirection: TextDirection.rtl,
        child: Scaffold(
          appBar: const MtAppBar(title: CareCopy.navProviders),
          body: ListView(
            padding: const EdgeInsets.all(MtTokens.space4),
            children: [
              const MtScreenTitle(
                title: CareCopy.navProviders,
                subtitle: CareCopy.providersSubtitle,
              ),
              MtFormField(
                label: CareCopy.search,
                child: TextField(
                  controller: _searchCtrl,
                  decoration: const InputDecoration(
                    hintText: CareCopy.providersSearchPlaceholder,
                    border: OutlineInputBorder(),
                  ),
                  onSubmitted: (_) => _load(),
                ),
              ),
              const SizedBox(height: MtTokens.space3),
              Wrap(
                spacing: MtTokens.space2,
                runSpacing: MtTokens.space2,
                children: [
                  MtChip(
                    label: CareCopy.providersTypeAll,
                    tone: _type.isEmpty ? MtChipTone.selected : MtChipTone.neutral,
                    onTap: () {
                      setState(() => _type = '');
                      _load();
                    },
                  ),
                  for (final entry in CareCopy.providerTypes.entries)
                    MtChip(
                      label: entry.value,
                      tone: _type == entry.key
                          ? MtChipTone.selected
                          : MtChipTone.neutral,
                      onTap: () {
                        setState(() => _type = entry.key);
                        _load();
                      },
                    ),
                ],
              ),
              const SizedBox(height: MtTokens.space4),
              if (_loading)
                const MtLoadingState()
              else if (_error != null)
                MtErrorState(message: _error!, onRetry: _load)
              else if (_items.isEmpty)
                MtEmptyState(
                  icon: Icons.local_hospital_outlined,
                  title: CareCopy.providersEmptyTitle,
                  body: CareCopy.providersEmptyBody,
                  actionLabel: CareCopy.clearFilters,
                  onAction: () {
                    _searchCtrl.clear();
                    setState(() => _type = '');
                    _load();
                  },
                )
              else
                for (final p in _items) ...[
                  MtListRow(
                    leading: MtAvatar(
                      name: p['name']?.toString() ?? '',
                      photoUrl: widget.api.photoUrl(
                        '/me/providers/${p['id']}/photo',
                        p['photoPath']?.toString(),
                      ),
                      authToken: widget.api.token,
                    ),
                    title: p['name']?.toString() ?? '—',
                    subtitle:
                        '${CareCopy.providerTypes[p['type']] ?? p['type'] ?? ''} · ${p['area'] ?? ''}',
                    meta: Wrap(
                      spacing: MtTokens.space2,
                      runSpacing: MtTokens.space1,
                      children: [
                        if (p['open24Hours'] == true)
                          const MtChip(
                            label: CareCopy.providerOpen24,
                            tone: MtChipTone.success,
                          ),
                        if ((p['emergencyPhone']?.toString() ?? '').isNotEmpty)
                          MtChip(
                            label: '${CareCopy.providerEmergencyCall}: ${p['emergencyPhone']}',
                            tone: MtChipTone.danger,
                            onTap: () => launchUrl(
                              Uri(scheme: 'tel', path: p['emergencyPhone'].toString()),
                            ),
                          ),
                      ],
                    ),
                    onTap: () => Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => ProviderDetailScreen(
                          api: widget.api,
                          providerId: p['id'].toString(),
                          activated: widget.activated,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: MtTokens.space2),
                ],
            ],
          ),
        ),
      );
}

/// 7.3 Provider detail screen
class ProviderDetailScreen extends StatefulWidget {
  const ProviderDetailScreen({
    super.key,
    required this.api,
    required this.providerId,
    this.activated = true,
  });

  final CareApi api;
  final String providerId;
  final bool activated;

  @override
  State<ProviderDetailScreen> createState() => _ProviderDetailScreenState();
}

class _ProviderDetailScreenState extends State<ProviderDetailScreen> {
  Map<String, dynamic>? _data;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await widget.api.providerDetail(widget.providerId);
      if (mounted) setState(() => _data = res);
    } catch (e) {
      if (mounted) setState(() => _error = CareCopy.errorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final provider = _data?['provider'] is Map
        ? Map<String, dynamic>.from(_data!['provider'] as Map)
        : null;
    final doctors = CareApi._list(_data?['doctors']);
    final specialties = CareApi._list(_data?['specialties']);

    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        appBar: MtAppBar(
          title: provider?['name']?.toString() ?? CareCopy.navProviders,
        ),
        body: ListView(
          padding: const EdgeInsets.all(MtTokens.space4),
          children: [
            if (_loading)
              const MtLoadingState()
            else if (_error != null)
              MtErrorState(message: _error!, onRetry: _load)
            else if (provider != null) ...[
              MtCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        MtAvatar(
                          name: provider['name']?.toString() ?? '',
                          photoUrl: widget.api.photoUrl(
                            '/me/providers/${provider['id']}/photo',
                            provider['photoPath']?.toString(),
                          ),
                          authToken: widget.api.token,
                          size: 56,
                        ),
                        const SizedBox(width: MtTokens.space3),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(provider['name']?.toString() ?? '—',
                                  style: MtTokens.screenTitle),
                              Text(
                                '${provider['area'] ?? ''} · ${provider['city'] ?? ''}',
                                style: MtTokens.rowSubtitle,
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: MtTokens.space3),
                    Text(
                      '${CareCopy.providerAddressLabel}: ${provider['addressLine'] ?? '—'}',
                      style: MtTokens.rowSubtitle,
                    ),
                    if ((provider['phone']?.toString() ?? '').isNotEmpty)
                      Text(
                        '${CareCopy.providerPhoneLabel}: ${provider['phone']}',
                        style: MtTokens.rowSubtitle,
                      ),
                    const SizedBox(height: MtTokens.space3),
                    Wrap(
                      spacing: MtTokens.space2,
                      runSpacing: MtTokens.space2,
                      children: [
                        if (provider['open24Hours'] == true)
                          const MtChip(
                            label: CareCopy.providerOpen24,
                            tone: MtChipTone.success,
                          ),
                        if ((provider['emergencyPhone']?.toString() ?? '').isNotEmpty)
                          MtButton(
                            label: CareCopy.providerEmergencyCall,
                            variant: MtButtonVariant.danger,
                            icon: Icons.call_outlined,
                            onPressed: () => launchUrl(
                              Uri(scheme: 'tel', path: provider['emergencyPhone'].toString()),
                            ),
                          ),
                        MtButton(
                          label: CareCopy.providerSeeDoctors,
                          variant: MtButtonVariant.raised,
                          onPressed: () => Navigator.of(context).push(
                            MaterialPageRoute(
                              builder: (_) => DoctorsScreen(
                                api: widget.api,
                                providerId: widget.providerId,
                                activated: widget.activated,
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              if (specialties.isNotEmpty) ...[
                const MtSectionHead(label: CareCopy.providerSpecialtiesLabel),
                Wrap(
                  spacing: MtTokens.space2,
                  runSpacing: MtTokens.space2,
                  children: [
                    for (final sp in specialties)
                      MtChip(label: sp['nameAr']?.toString() ?? '—'),
                  ],
                ),
              ],
              if (doctors.isNotEmpty) ...[
                const MtSectionHead(label: CareCopy.providerDoctorsLabel),
                for (final doc in doctors) ...[
                  MtListRow(
                    leading: MtAvatar(
                      name: doc['name']?.toString() ?? '',
                      photoUrl: widget.api.photoUrl(
                        '/me/doctors/${doc['doctorUserId']}/photo',
                        doc['photoPath']?.toString(),
                      ),
                      authToken: widget.api.token,
                    ),
                    title: doc['name']?.toString() ?? '—',
                    subtitle: doc['specialtyNameAr']?.toString(),
                    onTap: () => Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => DoctorProfileScreen(
                          api: widget.api,
                          doctorUserId: doc['doctorUserId'].toString(),
                          activated: widget.activated,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: MtTokens.space2),
                ],
              ],
            ],
          ],
        ),
      ),
    );
  }
}

/// 7.4 Specialties screen
class SpecialtiesScreen extends StatefulWidget {
  const SpecialtiesScreen({super.key, required this.api, this.activated = true});

  final CareApi api;
  final bool activated;

  @override
  State<SpecialtiesScreen> createState() => _SpecialtiesScreenState();
}

class _SpecialtiesScreenState extends State<SpecialtiesScreen> {
  final _searchCtrl = TextEditingController();
  List<Map<String, dynamic>> _items = const [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final list = await widget.api.specialties();
      if (mounted) setState(() => _items = list);
    } catch (e) {
      if (mounted) setState(() => _error = CareCopy.errorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final q = _searchCtrl.text.trim().toLowerCase();
    final filtered = q.isEmpty
        ? _items
        : _items
            .where((s) =>
                (s['nameAr']?.toString().toLowerCase().contains(q) ?? false) ||
                (s['nameEn']?.toString().toLowerCase().contains(q) ?? false))
            .toList();

    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        appBar: const MtAppBar(title: CareCopy.navSpecialties),
        body: ListView(
          padding: const EdgeInsets.all(MtTokens.space4),
          children: [
            const MtScreenTitle(
              title: CareCopy.navSpecialties,
              subtitle: CareCopy.specialtiesSubtitle,
            ),
            MtFormField(
              label: CareCopy.search,
              child: TextField(
                controller: _searchCtrl,
                decoration: const InputDecoration(
                  hintText: CareCopy.specialtiesSearchPlaceholder,
                  border: OutlineInputBorder(),
                ),
                onChanged: (_) => setState(() {}),
              ),
            ),
            const SizedBox(height: MtTokens.space4),
            if (_loading)
              const MtLoadingState()
            else if (_error != null)
              MtErrorState(message: _error!, onRetry: _load)
            else if (filtered.isEmpty)
              MtEmptyState(
                icon: Icons.medical_services_outlined,
                title: CareCopy.specialtiesEmptyTitle,
                body: CareCopy.specialtiesEmptyBody,
                actionLabel: CareCopy.clearFilters,
                onAction: () => setState(() => _searchCtrl.clear()),
              )
            else
              for (final sp in filtered) ...[
                MtListRow(
                  title: sp['nameAr']?.toString() ?? '—',
                  subtitle: CareCopy.specialtiesDoctorCount(
                    (sp['doctorCount'] as num?)?.toInt() ?? 0,
                  ),
                  onTap: () => Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => DoctorsScreen(
                        api: widget.api,
                        specialtyId: sp['id'].toString(),
                        activated: widget.activated,
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: MtTokens.space2),
              ],
          ],
        ),
      ),
    );
  }
}

/// 7.5 Doctors list screen
class DoctorsScreen extends StatefulWidget {
  const DoctorsScreen({
    super.key,
    required this.api,
    this.specialtyId,
    this.providerId,
    this.activated = true,
  });

  final CareApi api;
  final String? specialtyId;
  final String? providerId;
  final bool activated;

  @override
  State<DoctorsScreen> createState() => _DoctorsScreenState();
}

class _DoctorsScreenState extends State<DoctorsScreen> {
  final _searchCtrl = TextEditingController();
  List<Map<String, dynamic>> _items = const [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await widget.api.doctors(
        specialtyId: widget.specialtyId,
        providerId: widget.providerId,
        q: _searchCtrl.text.trim(),
      );
      if (mounted) setState(() => _items = CareApi._list(res['items']));
    } catch (e) {
      if (mounted) setState(() => _error = CareCopy.errorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) => Directionality(
        textDirection: TextDirection.rtl,
        child: Scaffold(
          appBar: const MtAppBar(title: CareCopy.navDoctors),
          body: ListView(
            padding: const EdgeInsets.all(MtTokens.space4),
            children: [
              const MtScreenTitle(
                title: CareCopy.navDoctors,
                subtitle: CareCopy.doctorsSubtitle,
              ),
              MtFormField(
                label: CareCopy.search,
                child: TextField(
                  controller: _searchCtrl,
                  decoration: const InputDecoration(
                    hintText: CareCopy.doctorsSearchPlaceholder,
                    border: OutlineInputBorder(),
                  ),
                  onSubmitted: (_) => _load(),
                ),
              ),
              const SizedBox(height: MtTokens.space4),
              if (_loading)
                const MtLoadingState()
              else if (_error != null)
                MtErrorState(message: _error!, onRetry: _load)
              else if (_items.isEmpty)
                const MtEmptyState(
                  icon: Icons.person_search_outlined,
                  title: CareCopy.doctorsEmptyTitle,
                  body: CareCopy.doctorsEmptyBody,
                )
              else
                for (final doc in _items) ...[
                  MtListRow(
                    leading: MtAvatar(
                      name: doc['name']?.toString() ?? '',
                      photoUrl: widget.api.photoUrl(
                        '/me/doctors/${doc['doctorUserId']}/photo',
                        doc['photoPath']?.toString(),
                      ),
                      authToken: widget.api.token,
                    ),
                    title: doc['name']?.toString() ?? '—',
                    subtitle:
                        '${doc['specialtyNameAr'] ?? ''} · ${doc['providerName'] ?? ''}',
                    meta: Text(
                      doc['nextAvailableAt'] != null
                          ? '${CareCopy.doctorsNextAvailable}: ${CareCopy.formatDateTime(doc['nextAvailableAt'].toString())}'
                          : CareCopy.doctorsNoSlotYet,
                      style: MtTokens.eyebrow,
                    ),
                    onTap: () => Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => DoctorProfileScreen(
                          api: widget.api,
                          doctorUserId: doc['doctorUserId'].toString(),
                          activated: widget.activated,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: MtTokens.space2),
                ],
            ],
          ),
        ),
      );
}

/// 7.6 Doctor profile screen
class DoctorProfileScreen extends StatefulWidget {
  const DoctorProfileScreen({
    super.key,
    required this.api,
    required this.doctorUserId,
    this.activated = true,
  });

  final CareApi api;
  final String doctorUserId;
  final bool activated;

  @override
  State<DoctorProfileScreen> createState() => _DoctorProfileScreenState();
}

class _DoctorProfileScreenState extends State<DoctorProfileScreen> {
  Map<String, dynamic>? _doctor;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await widget.api.doctorDetail(widget.doctorUserId);
      if (mounted) {
        setState(
            () => _doctor = Map<String, dynamic>.from(res['doctor'] as Map));
      }
    } catch (e) {
      if (mounted) setState(() => _error = CareCopy.errorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final doc = _doctor;
    final languages = (doc?['languages'] as List? ?? const [])
        .map((e) => e.toString())
        .toList();
    final providers = CareApi._list(doc?['providers']);

    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        appBar: MtAppBar(title: doc?['name']?.toString() ?? CareCopy.navDoctors),
        body: ListView(
          padding: const EdgeInsets.all(MtTokens.space4),
          children: [
            if (_loading)
              const MtLoadingState()
            else if (_error != null)
              MtErrorState(message: _error!, onRetry: _load)
            else if (doc != null)
              MtCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        MtAvatar(
                          name: doc['name']?.toString() ?? '',
                          photoUrl: widget.api.photoUrl(
                            '/me/doctors/${doc['doctorUserId']}/photo',
                            doc['photoPath']?.toString(),
                          ),
                          authToken: widget.api.token,
                          size: 64,
                        ),
                        const SizedBox(width: MtTokens.space3),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(doc['name']?.toString() ?? '—',
                                  style: MtTokens.screenTitle),
                              if ((doc['title']?.toString() ?? '').isNotEmpty)
                                Text(doc['title'].toString(),
                                    style: MtTokens.rowSubtitle),
                              if ((doc['specialtyNameAr']?.toString() ?? '')
                                  .isNotEmpty)
                                Text(doc['specialtyNameAr'].toString(),
                                    style: MtTokens.eyebrow),
                            ],
                          ),
                        ),
                      ],
                    ),
                    if ((doc['bioAr']?.toString() ?? '').isNotEmpty) ...[
                      const MtSectionHead(label: CareCopy.doctorsBioLabel),
                      Text(doc['bioAr'].toString(), style: MtTokens.rowSubtitle),
                    ],
                    if (languages.isNotEmpty) ...[
                      const MtSectionHead(label: CareCopy.doctorsLanguagesLabel),
                      Wrap(
                        spacing: MtTokens.space2,
                        runSpacing: MtTokens.space2,
                        children: [
                          for (final lang in languages) MtChip(label: lang),
                        ],
                      ),
                    ],
                    if (providers.isNotEmpty) ...[
                      const MtSectionHead(label: CareCopy.doctorsProvidersLabel),
                      Wrap(
                        spacing: MtTokens.space2,
                        runSpacing: MtTokens.space2,
                        children: [
                          for (final p in providers)
                            MtChip(label: p['name']?.toString() ?? '—'),
                        ],
                      ),
                    ],
                    const SizedBox(height: MtTokens.space4),
                    MtButton(
                      label: CareCopy.doctorsBookButton,
                      variant: MtButtonVariant.raised,
                      onPressed: () => Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) => BookingScreen(
                            api: widget.api,
                            doctor: doc,
                            activated: widget.activated,
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// 7.7 Booking screen (Idempotency-Key + cutoff notice + confirmation)
class BookingScreen extends StatefulWidget {
  const BookingScreen({
    super.key,
    required this.api,
    required this.doctor,
    this.activated = true,
  });

  final CareApi api;
  final Map<String, dynamic> doctor;
  final bool activated;

  @override
  State<BookingScreen> createState() => _BookingScreenState();
}

class _BookingScreenState extends State<BookingScreen> {
  final _reasonCtrl = TextEditingController();
  late final String _idempotencyKey;
  List<Map<String, dynamic>> _days = const [];
  List<Map<String, dynamic>> _dependents = const [];
  String? _selectedDate;
  String? _selectedSlotId;
  String _dependentId = '';
  bool _loading = true;
  bool _submitting = false;
  String? _error;
  Map<String, dynamic>? _confirmed;

  @override
  void initState() {
    super.initState();
    _idempotencyKey = CareApi.newIdempotencyKey();
    _load();
  }

  @override
  void dispose() {
    _reasonCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final now = DateTime.now();
    final to = now.add(const Duration(days: 14));
    try {
      final results = await Future.wait([
        widget.api.availability(
          widget.doctor['doctorUserId'].toString(),
          _dateParam(now),
          _dateParam(to),
        ),
        widget.api.dependents().catchError((_) => <Map<String, dynamic>>[]),
      ]);
      final days = results[0];
      if (mounted) {
        setState(() {
          _days = days;
          _dependents = results[1];
          if (days.isNotEmpty) _selectedDate = days.first['date']?.toString();
        });
      }
    } catch (e) {
      if (mounted) setState(() => _error = CareCopy.errorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _submit() async {
    if (!widget.activated) {
      setState(() => _error = CareCopy.pendingActivationNotice);
      return;
    }
    if (_selectedSlotId == null || _selectedSlotId!.isEmpty) {
      setState(() => _error = CareCopy.bookingSelectSlotFirst);
      return;
    }
    if (_reasonCtrl.text.trim().length > 280) {
      setState(() => _error = CareCopy.bookingReasonTooLong);
      return;
    }
    setState(() {
      _submitting = true;
      _error = null;
    });
    try {
      final appt = await widget.api.createAppointment(
        doctorUserId: widget.doctor['doctorUserId'].toString(),
        slotId: _selectedSlotId!,
        dependentId: _dependentId,
        reason: _reasonCtrl.text,
        idempotencyKey: _idempotencyKey,
      );
      if (mounted) setState(() => _confirmed = appt);
    } catch (e) {
      if (mounted) setState(() => _error = CareCopy.errorMessage(e));
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) => Directionality(
        textDirection: TextDirection.rtl,
        child: Scaffold(
          appBar: const MtAppBar(title: CareCopy.bookingTitle),
          body: ListView(
            padding: const EdgeInsets.all(MtTokens.space4),
            children: [
              if (_confirmed != null) ...[
                const MtScreenTitle(
                  title: CareCopy.bookingConfirmedTitle,
                  subtitle: CareCopy.bookingConfirmedBody,
                ),
                MtAppointmentCard(appointment: _confirmed!),
                const SizedBox(height: MtTokens.space4),
                MtButton(
                  label: CareCopy.back,
                  variant: MtButtonVariant.primary,
                  onPressed: () => Navigator.of(context).pop(),
                ),
              ] else ...[
                MtScreenTitle(
                  title: CareCopy.bookingTitle,
                  subtitle: widget.doctor['name']?.toString(),
                ),
                if (!widget.activated)
                  Container(
                    margin: const EdgeInsets.only(bottom: MtTokens.space3),
                    padding: const EdgeInsets.all(MtTokens.space3),
                    decoration: BoxDecoration(
                      color: MtTokens.warningSurface,
                      borderRadius: BorderRadius.circular(MtTokens.radiusControl),
                    ),
                    child: Text(
                      CareCopy.pendingActivationNotice,
                      style: MtTokens.rowSubtitle.copyWith(color: MtTokens.warning),
                    ),
                  ),
                if (_loading)
                  const MtLoadingState()
                else ...[
                  if (_error != null) ...[
                    Container(
                      margin: const EdgeInsets.only(bottom: MtTokens.space3),
                      padding: const EdgeInsets.all(MtTokens.space3),
                      decoration: BoxDecoration(
                        color: MtTokens.dangerSurface,
                        borderRadius: BorderRadius.circular(MtTokens.radiusControl),
                      ),
                      child: Text(
                        _error!,
                        style: MtTokens.rowSubtitle.copyWith(color: MtTokens.danger),
                      ),
                    ),
                  ],
                  MtSlotPicker(
                    days: _days,
                    selectedDate: _selectedDate,
                    selectedSlotId: _selectedSlotId,
                    onSelectDate: (d) => setState(() {
                      _selectedDate = d;
                      _selectedSlotId = null;
                    }),
                    onSelectSlot: (id) => setState(() => _selectedSlotId = id),
                  ),
                  if (_dependents.isNotEmpty) ...[
                    const SizedBox(height: MtTokens.space4),
                    MtFormField(
                      label: CareCopy.bookingForWhom,
                      child: DropdownButtonFormField<String>(
                        initialValue: _dependentId,
                        decoration: const InputDecoration(
                          border: OutlineInputBorder(),
                        ),
                        items: [
                          const DropdownMenuItem(
                            value: '',
                            child: Text(CareCopy.bookingSelf),
                          ),
                          for (final d in _dependents)
                            DropdownMenuItem(
                              value: d['id'].toString(),
                              child: Text(d['fullName']?.toString() ??
                                  d['name']?.toString() ??
                                  'تابع'),
                            ),
                        ],
                        onChanged: (v) =>
                            setState(() => _dependentId = v ?? ''),
                      ),
                    ),
                  ],
                  const SizedBox(height: MtTokens.space4),
                  MtFormField(
                    label: CareCopy.bookingReasonLabel,
                    helper: CareCopy.bookingReasonHint,
                    child: TextField(
                      controller: _reasonCtrl,
                      maxLength: 280,
                      maxLines: 3,
                      decoration: const InputDecoration(
                        border: OutlineInputBorder(),
                      ),
                    ),
                  ),
                  const SizedBox(height: MtTokens.space2),
                  Container(
                    padding: const EdgeInsets.all(MtTokens.space3),
                    decoration: BoxDecoration(
                      color: MtTokens.warningSurface,
                      borderRadius: BorderRadius.circular(MtTokens.radiusControl),
                    ),
                    child: Text(
                      CareCopy.bookingCutoffNotice,
                      style: MtTokens.eyebrow.copyWith(color: MtTokens.warning),
                    ),
                  ),
                  const SizedBox(height: MtTokens.space4),
                  MtButton(
                    label: CareCopy.bookingConfirmButton,
                    variant: MtButtonVariant.raised,
                    loading: _submitting,
                    onPressed: widget.activated ? _submit : null,
                  ),
                ],
              ],
            ],
          ),
        ),
      );
}

/// 7.8 Appointments section embedded inside existing tab 4 (المتابعات) — no 6th nav tab.
class AppointmentsSection extends StatefulWidget {
  const AppointmentsSection({super.key, required this.api});

  final CareApi api;

  @override
  State<AppointmentsSection> createState() => _AppointmentsSectionState();
}

class _AppointmentsSectionState extends State<AppointmentsSection> {
  String _status = 'upcoming';
  String _dependentId = '';
  List<Map<String, dynamic>> _items = const [];
  List<Map<String, dynamic>> _dependents = const [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait([
        widget.api.appointments(status: _status, dependentId: _dependentId),
        widget.api.dependents().catchError((_) => <Map<String, dynamic>>[]),
      ]);
      if (mounted) {
        setState(() {
          _items = results[0];
          _dependents = results[1];
        });
      }
    } catch (e) {
      if (mounted) setState(() => _error = CareCopy.errorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _cancel(Map<String, dynamic> appt) async {
    final reasonCtrl = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => Directionality(
        textDirection: TextDirection.rtl,
        child: AlertDialog(
          title: const Text(CareCopy.appointmentCancelTitle),
          content: TextField(
            controller: reasonCtrl,
            decoration: const InputDecoration(
              labelText: CareCopy.appointmentCancelReasonLabel,
              border: OutlineInputBorder(),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text(CareCopy.close),
            ),
            FilledButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              style: FilledButton.styleFrom(backgroundColor: MtTokens.danger),
              child: const Text(CareCopy.appointmentCancelConfirm),
            ),
          ],
        ),
      ),
    );
    if (ok != true) return;
    try {
      await widget.api.cancelAppointment(
        appt['id'].toString(),
        reason: reasonCtrl.text,
      );
      await _load();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(CareCopy.errorMessage(e))),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const MtSectionHead(label: CareCopy.navAppointments),
          if (_dependents.isNotEmpty) ...[
            MtDependentSwitcher(
              dependents: _dependents,
              selectedId: _dependentId,
              onChanged: (v) {
                setState(() => _dependentId = v);
                _load();
              },
            ),
            const SizedBox(height: MtTokens.space2),
          ],
          Wrap(
            spacing: MtTokens.space2,
            runSpacing: MtTokens.space2,
            children: [
              for (final tab in const [
                ('upcoming', CareCopy.appointmentsTabUpcoming),
                ('past', CareCopy.appointmentsTabPast),
                ('cancelled', CareCopy.appointmentsTabCancelled),
              ])
                MtChip(
                  label: tab.$2,
                  tone: _status == tab.$1
                      ? MtChipTone.selected
                      : MtChipTone.neutral,
                  onTap: () {
                    setState(() => _status = tab.$1);
                    _load();
                  },
                ),
            ],
          ),
          const SizedBox(height: MtTokens.space3),
          if (_loading)
            const MtLoadingState()
          else if (_error != null)
            MtErrorState(message: _error!, onRetry: _load)
          else if (_items.isEmpty)
            MtEmptyState(
              icon: Icons.event_note_outlined,
              title: _status == 'upcoming'
                  ? CareCopy.appointmentsEmptyUpcomingTitle
                  : _status == 'past'
                      ? CareCopy.appointmentsEmptyPastTitle
                      : CareCopy.appointmentsEmptyCancelledTitle,
              body: _status == 'upcoming'
                  ? CareCopy.appointmentsEmptyUpcomingBody
                  : _status == 'past'
                      ? CareCopy.appointmentsEmptyPastBody
                      : CareCopy.appointmentsEmptyCancelledBody,
            )
          else
            for (final appt in _items) ...[
              MtAppointmentCard(
                appointment: appt,
                onCancel: _status == 'upcoming' ? () => _cancel(appt) : null,
              ),
              const SizedBox(height: MtTokens.space2),
            ],
        ],
      );
}
