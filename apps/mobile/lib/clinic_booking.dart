import 'package:flutter/material.dart';

typedef ClinicRequest = Future<dynamic> Function(
  String path, {
  Object? body,
  String? patientProfile,
});

class ClinicBookingScreen extends StatefulWidget {
  const ClinicBookingScreen({
    super.key,
    required this.request,
    required this.profileId,
    this.patientName,
    this.showAppointments = false,
  });
  final ClinicRequest request;
  final String? profileId, patientName;
  final bool showAppointments;
  @override
  State<ClinicBookingScreen> createState() => _ClinicBookingScreenState();
}

class _ClinicBookingScreenState extends State<ClinicBookingScreen> {
  bool english = false, busy = false, mine = false, sponsored = false;
  String? error, notice, pickedDate;
  int step = 0;
  List branches = [],
      specialties = [],
      doctors = [],
      slots = [],
      sponsors = [],
      appointments = [];
  List<String> dates = [];
  List<Map> profiles = [];
  String? get patientProfile =>
      profile?['primary'] == true ? null : profile?['id'] as String?;
  Map? branch, specialty, doctor, hold, slot, profile, changing;
  final form = GlobalKey<FormState>();
  final first = TextEditingController(),
      last = TextEditingController(),
      mobile = TextEditingController(),
      email = TextEditingController(),
      dob = TextEditingController();
  String visit = 'FIRST_VISIT', gender = 'UNDISCLOSED';
  String? sponsor;
  String tr(String ar, String en) => english ? en : ar;
  String label(Map? row) =>
      (row?[english ? 'nameEn' : 'nameAr'] ??
              row?['nameEn'] ??
              row?['nameAr'] ??
              '')
          .toString();
  String get base => '/clinics/${branch?['tenantId']}';
  String date(DateTime value) => value.toIso8601String().substring(0, 10);
  String minute(int n) =>
      '${(n ~/ 60 % 24).toString().padLeft(2, '0')}:${(n % 60).toString().padLeft(2, '0')}';
  String get patient => profile?['primary'] == true
      ? tr('نفسي', 'Myself')
      : (profile?['name'] ?? widget.patientName ?? '').toString();

  @override
  void initState() {
    super.initState();
    load();
  }

  @override
  void dispose() {
    for (final controller in [first, last, mobile, email, dob]) {
      controller.dispose();
    }
    super.dispose();
  }

  Future<void> run(Future<void> Function() action) async {
    if (busy) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await action();
    } catch (_) {
      if (mounted) {
        setState(
          () => error = tr(
            'تعذر إتمام الطلب. إذا انتهى الحجز المؤقت اختر موعدًا آخر.',
            'Unable to complete the request. If the hold expired, choose a new slot.',
          ),
        );
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> load() => run(() async {
    final values = await Future.wait([
      widget.request('/clinics/branches'),
      widget.request('/me/dependents'),
    ]);
    if (!mounted) return;
    final choices = <Map>[
      {'id': 'self', 'primary': true, 'name': widget.patientName ?? ''},
      ...(values[1] as List).map(
        (d) => {
          'id': d['id'],
          'name': d['fullName'],
          'dateOfBirth': d['birthDate'],
        },
      ),
    ];
    final eligible = choices.where(
      (p) => p['id'] == (widget.profileId ?? 'self'),
    );
    if (eligible.length != 1) throw StateError('Invalid patient profile');
    setState(() {
      branches = values[0] as List;
      profiles = choices;
      profile = eligible.single;
    });
    if (widget.showAppointments) {
      await listAppointments();
      if (mounted) setState(() => mine = true);
    }
  });
  Future<void> listAppointments() async {
    final rows = await widget.request(
      '/clinics/my-appointments',
      patientProfile: patientProfile,
    ) as List;
    if (!mounted) return;
    setState(() => appointments = rows);
  }

  void reset() {
    step = 0;
    branch = null;
    specialty = null;
    doctor = null;
    hold = null;
    slot = null;
    sponsored = false;
    sponsor = null;
  }

  Future<void> chooseBranch(Map b) => run(() async {
    final rows = await widget.request(
      '/clinics/${b['tenantId']}/branches/${b['id']}/specialties',
    ) as List;
    if (mounted) {
      setState(() {
        branch = b;
        specialties = rows;
        step = 1;
      });
    }
  });
  Future<void> chooseSpecialty(Map s) => run(() async {
    final rows =
        await widget.request('$base/specialties/${s['id']}/doctors') as List;
    if (mounted) {
      setState(() {
        specialty = s;
        doctors = rows;
        step = 2;
      });
    }
  });
  Future<void> chooseDoctor(Map d) => run(() async {
    // The server supplies the branch's calendar day and localized slot times.
    final from = DateTime.parse('${branch!['clinicToday']}T00:00:00Z');
    final to = from.add(const Duration(days: 34));
    final query = Uri(
      queryParameters: {
        'specialtyId': specialty!['id'].toString(),
        'from': date(from),
        'to': date(to),
      },
    ).query;
    final result = await Future.wait([
      widget.request('$base/doctors/${d['id']}/slots?$query'),
      widget.request('$base/sponsors'),
    ]);
    if (!mounted) return;
    final weekdays = (d['schedules'] as List).map((s) => s['weekday']).toSet();
    final days = List.generate(
      35,
      (i) => from.add(Duration(days: i)),
    ).where((d) => weekdays.contains(d.weekday)).map(date).toList();
    setState(() {
      doctor = d;
      slots = result[0] as List;
      sponsors = result[1] as List;
      dates = days;
      pickedDate = days.firstOrNull;
      step = 3;
    });
  });
  Future<void> reserve(Map s) => run(() async {
    final result =
        await widget.request('$base/holds', body: {'slotId': s['id']}) as Map;
    if (!mounted) return;
    setState(() {
      hold = result;
      slot = s;
      step = 4;
      first.clear();
      last.clear();
      mobile.clear();
      email.clear();
      dob.text = (profile?['dateOfBirth'] ?? '').toString().split('T').first;
      visit = 'FIRST_VISIT';
      gender = 'UNDISCLOSED';
      sponsored = false;
      sponsor = null;
    });
  });
  Future<void> submit() => run(() async {
    if (form.currentState?.validate() != true ||
        hold == null ||
        profile == null) {
      return;
    }
    final body = {
      'holdId': hold!['id'],
      'visitType': visit,
      'firstName': first.text.trim(),
      'lastName': last.text.trim(),
      'gender': gender,
      'dateOfBirth': dob.text,
      'contactMobile': mobile.text.trim(),
      if (email.text.trim().isNotEmpty) 'contactEmail': email.text.trim(),
      if (sponsored && sponsor != null) 'sponsorId': sponsor,
    };
    await widget.request(
      '$base/appointments${changing == null ? '' : '/${changing!['id']}/reschedule'}',
      body: body,
      patientProfile: patientProfile,
    );
    if (!mounted) return;
    setState(() {
      notice = changing == null
          ? tr('تم تسجيل الموعد', 'Appointment booked')
          : tr('تم تغيير الموعد', 'Appointment rescheduled');
      changing = null;
      mine = true;
      reset();
    });
    await listAppointments();
  });
  Future<void> cancel(Map a) async {
    final accepted = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(tr('إلغاء الموعد؟', 'Cancel appointment?')),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(tr('رجوع', 'Back')),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: Text(tr('إلغاء الموعد', 'Cancel appointment')),
          ),
        ],
      ),
    );
    if (accepted != true || !mounted) return;
    await run(() async {
      await widget.request(
        '/clinics/${a['tenantId']}/appointments/${a['id']}/cancel',
        body: {},
        patientProfile: patientProfile,
      );
      await listAppointments();
      if (mounted) {
        setState(() => notice = tr('تم إلغاء الموعد', 'Appointment cancelled'));
      }
    });
  }

  String status(String value) => switch (value) {
    'PENDING' => tr('بانتظار التأكيد', 'Awaiting confirmation'),
    'CONFIRMED' => tr('مؤكد', 'Confirmed'),
    'CANCELLED' => tr('ملغي', 'Cancelled'),
    'COMPLETED' => tr('مكتمل', 'Completed'),
    'CHECKED_IN' => tr('تم الوصول', 'Checked in'),
    'NO_SHOW' => tr('لم يحضر', 'No show'),
    _ => value,
  };
  Widget empty() => Padding(
    padding: const EdgeInsets.all(12),
    child: Text(tr('لا توجد بيانات متاحة', 'Nothing available yet')),
  );
  Widget field(
    String title,
    TextEditingController controller, {
    TextInputType? keyboard,
    String? Function(String?)? validator,
    int? maxLength,
  }) => Padding(
    padding: const EdgeInsets.only(bottom: 12),
    child: TextFormField(
      controller: controller,
      keyboardType: keyboard,
      maxLength: maxLength,
      decoration: InputDecoration(
        labelText: title,
        border: const OutlineInputBorder(),
      ),
      validator:
          validator ??
          (v) => v == null || v.trim().isEmpty ? tr('مطلوب', 'Required') : null,
    ),
  );
  Widget drop(
    String title,
    String value,
    Map<String, String> values,
    void Function(String) change,
  ) => Padding(
    padding: const EdgeInsets.only(bottom: 12),
    child: DropdownButtonFormField<String>(
      initialValue: value,
      decoration: InputDecoration(
        labelText: title,
        border: const OutlineInputBorder(),
      ),
      items: values.entries
          .map((e) => DropdownMenuItem(value: e.key, child: Text(e.value)))
          .toList(),
      onChanged: busy
          ? null
          : (v) {
              if (v != null) setState(() => change(v));
            },
    ),
  );
  List<Widget> content() {
    if (mine) {
      return [
        if (appointments.isEmpty) empty(),
        for (final a in appointments)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    label(a['slot']?['schedule']?['doctor'] as Map?),
                    style: Theme.of(context).textTheme.titleLarge,
                  ),
                  Text(
                    '${label(a['slot']?['schedule']?['specialty'] as Map?)} · ${label(a['slot']?['schedule']?['specialty']?['branch'] as Map?)}',
                  ),
                  Text('${a['localDate']}  ${a['localTime']}'),
                  Text(status(a['status'] as String)),
                  if (a['fee'] != null)
                    Text(
                      '${tr('رسوم الكشف', 'Fee')}: ${a['fee']} ${a['currency']}',
                    ),
                  if (['PENDING', 'CONFIRMED'].contains(a['status']) &&
                      DateTime.parse(a['startAt']).isAfter(DateTime.now()))
                    Wrap(
                      spacing: 8,
                      children: [
                        OutlinedButton(
                          onPressed: busy
                              ? null
                              : () => setState(() {
                                  reset();
                                  changing = a as Map;
                                  mine = false;
                                }),
                          child: Text(tr('تغيير الموعد', 'Reschedule')),
                        ),
                        TextButton(
                          onPressed: busy ? null : () => cancel(a as Map),
                          child: Text(tr('إلغاء الموعد', 'Cancel')),
                        ),
                      ],
                    ),
                ],
              ),
            ),
          ),
      ];
    }
    if (step == 0) {
      final rows = branches
          .where(
            (b) => changing == null || b['tenantId'] == changing!['tenantId'],
          )
          .toList();
      return [
        Text(
          tr('اختر الفرع', 'Choose a branch'),
          style: Theme.of(context).textTheme.titleLarge,
        ),
        if (rows.isEmpty) empty(),
        for (final b in rows)
          Card(
            child: ListTile(
              title: Text(label(b as Map)),
              subtitle: b['hotline'] == null
                  ? null
                  : Text(b['hotline'].toString()),
              onTap: busy || profile == null ? null : () => chooseBranch(b),
            ),
          ),
      ];
    }
    if (step == 1) {
      return [
        Text(
          tr('اختر التخصص', 'Choose a specialty'),
          style: Theme.of(context).textTheme.titleLarge,
        ),
        if (specialties.isEmpty) empty(),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final s in specialties)
              OutlinedButton(
                onPressed: busy ? null : () => chooseSpecialty(s as Map),
                child: Text(label(s as Map)),
              ),
          ],
        ),
      ];
    }
    if (step == 2) {
      return [
        Text(
          tr('اختر الطبيب', 'Choose a doctor'),
          style: Theme.of(context).textTheme.titleLarge,
        ),
        if (doctors.isEmpty) empty(),
        for (final d in doctors)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    label(d as Map),
                    style: Theme.of(context).textTheme.titleLarge,
                  ),
                  Text(label(specialty)),
                  if (d[english ? 'bioEn' : 'bioAr'] != null)
                    Text(d[english ? 'bioEn' : 'bioAr'].toString()),
                  for (final s in d['schedules'] as List)
                    Text(
                      '${(english ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] : ['الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت', 'الأحد'])[(s['weekday'] as int) - 1]} ${minute(s['startMinute'])} - ${minute(s['endMinute'])} · ${s['slotMinutes']} ${tr('دقيقة', 'min')}${s['fee'] == null ? '' : ' · ${s['fee']} ${s['currency']}'}',
                    ),
                  FilledButton(
                    onPressed: busy ? null : () => chooseDoctor(d),
                    child: Text(tr('حجز موعد', 'Book appointment')),
                  ),
                ],
              ),
            ),
          ),
      ];
    }
    if (step == 3) {
      final shown = slots.where((s) => s['localDate'] == pickedDate).toList();
      return [
        Text(
          tr('اختر موعد الكشف', 'Choose a clinic time'),
          style: Theme.of(context).textTheme.titleLarge,
        ),
        Text(label(doctor)),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            children: [
              for (final d in dates)
                Padding(
                  padding: const EdgeInsetsDirectional.only(end: 6),
                  child: ChoiceChip(
                    label: Text(d),
                    selected: pickedDate == d,
                    onSelected: busy
                        ? null
                        : (_) => setState(() => pickedDate = d),
                  ),
                ),
            ],
          ),
        ),
        for (var group = 0; group < 3; group++) ...[
          Text(
            (english
                ? ['Morning', 'Afternoon', 'Evening']
                : ['صباحًا', 'بعد الظهر', 'مساءً'])[group],
            style: Theme.of(context).textTheme.titleMedium,
          ),
          if (!shown.any((s) => groupOf(s) == group))
            Text(tr('لا توجد مواعيد متاحة', 'No slots available')),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final s in shown.where((s) => groupOf(s) == group))
                OutlinedButton(
                  onPressed: busy ? null : () => reserve(s as Map),
                  child: Text(
                    '${s['localTime']} · ${s['slotMinutes']} ${tr('دقيقة', 'min')}',
                  ),
                ),
            ],
          ),
        ],
      ];
    }
    return [
      Card(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                label(doctor),
                style: Theme.of(context).textTheme.titleLarge,
              ),
              Text('${label(specialty)} · ${label(branch)}'),
              Text(
                '${slot?['localDate']} ${slot?['localTime']} · ${slot?['slotMinutes']} ${tr('دقيقة', 'min')}',
              ),
              if (slot?['fee'] != null)
                Text(
                  '${tr('رسوم الكشف', 'Fee')}: ${slot?['fee']} ${slot?['currency']}',
                ),
              Text('${tr('الحجز لـ', 'Booking for')}: $patient'),
              Text(
                tr(
                  'تم حجز الموعد مؤقتًا. أكمل البيانات للتأكيد.',
                  'Slot temporarily reserved. Complete your details to confirm.',
                ),
              ),
            ],
          ),
        ),
      ),
      Form(
        key: form,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            drop(tr('نوع الزيارة', 'Visit type'), visit, {
              'FIRST_VISIT': tr('كشف أول', 'First visit'),
              'FOLLOW_UP': tr('متابعة', 'Follow-up'),
            }, (v) => visit = v),
            field(tr('الاسم الأول', 'First name'), first, maxLength: 80),
            field(tr('اسم العائلة', 'Last name'), last, maxLength: 80),
            drop(tr('النوع', 'Gender'), gender, {
              'UNDISCLOSED': tr('عدم الإفصاح', 'Undisclosed'),
              'FEMALE': tr('أنثى', 'Female'),
              'MALE': tr('ذكر', 'Male'),
              'OTHER': tr('آخر', 'Other'),
            }, (v) => gender = v),
            TextFormField(
              controller: dob,
              readOnly: true,
              decoration: InputDecoration(
                labelText: tr('تاريخ الميلاد', 'Date of birth'),
                border: const OutlineInputBorder(),
              ),
              validator: (v) =>
                  v == null || v.isEmpty ? tr('مطلوب', 'Required') : null,
              onTap: busy
                  ? null
                  : () async {
                      final picked = await showDatePicker(
                        context: context,
                        initialDate:
                            DateTime.tryParse(dob.text) ?? DateTime.now(),
                        firstDate: DateTime(1900),
                        lastDate: DateTime.now(),
                      );
                      if (picked != null && mounted) {
                        setState(() => dob.text = date(picked));
                      }
                    },
            ),
            const SizedBox(height: 12),
            field(
              tr('رقم الهاتف', 'Mobile'),
              mobile,
              keyboard: TextInputType.phone,
              validator: (v) =>
                  RegExp(r'^\+?[0-9]{7,15}$').hasMatch(v?.trim() ?? '')
                  ? null
                  : tr('رقم غير صالح', 'Invalid number'),
            ),
            field(
              tr('البريد الإلكتروني (اختياري)', 'Email (optional)'),
              email,
              keyboard: TextInputType.emailAddress,
              validator: (v) =>
                  v == null ||
                      v.isEmpty ||
                      RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(v.trim())
                  ? null
                  : tr('بريد غير صالح', 'Invalid email'),
            ),
            Text(
              '${tr('قناة الطلب', 'Request channel')}: ${tr('البوابة الإلكترونية', 'Patient portal')}',
            ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(tr('هل توجد جهة رعاية؟', 'Sponsored visit?')),
              value: sponsored,
              onChanged: busy || sponsors.isEmpty
                  ? null
                  : (v) => setState(() {
                      sponsored = v;
                      sponsor = null;
                    }),
            ),
            if (sponsored)
              DropdownButtonFormField<String>(
                initialValue: sponsor,
                decoration: InputDecoration(
                  labelText: tr('جهة الرعاية', 'Sponsor'),
                ),
                items: [
                  for (final s in sponsors)
                    DropdownMenuItem(
                      value: s['id'].toString(),
                      child: Text(label(s as Map)),
                    ),
                ],
                validator: (v) => v == null ? tr('مطلوب', 'Required') : null,
                onChanged: busy ? null : (v) => setState(() => sponsor = v),
              ),
            FilledButton(
              onPressed: busy ? null : submit,
              child: Text(tr('تأكيد الحجز', 'Confirm appointment')),
            ),
          ],
        ),
      ),
    ];
  }

  int groupOf(dynamic s) {
    final h = int.parse(s['localTime'].toString().split(':').first);
    return h < 12
        ? 0
        : h < 17
        ? 1
        : 2;
  }

  @override
  Widget build(BuildContext context) => Directionality(
    textDirection: english ? TextDirection.ltr : TextDirection.rtl,
    child: Scaffold(
      appBar: AppBar(
        title: Text(tr('حجز العيادات', 'Clinic appointments')),
        actions: [
          TextButton(
            onPressed: busy ? null : () => setState(() => english = !english),
            child: Text(english ? 'العربية' : 'English'),
          ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Wrap(
              spacing: 8,
              children: [
                FilledButton.tonal(
                  onPressed: busy
                      ? null
                      : () => setState(() {
                          reset();
                          mine = false;
                          changing = null;
                          notice = null;
                        }),
                  child: Text(tr('حجز موعد', 'Book appointment')),
                ),
                FilledButton.tonal(
                  onPressed: busy
                      ? null
                      : () => run(() async {
                          await listAppointments();
                          if (mounted) {
                            setState(() {
                              reset();
                              mine = true;
                              changing = null;
                            });
                          }
                        }),
                  child: Text(tr('مواعيدي', 'My appointments')),
                ),
              ],
            ),
            if (profiles.isNotEmpty)
              DropdownButtonFormField<String>(
                initialValue: profile?['id'] as String?,
                decoration: InputDecoration(
                  labelText: tr('الحجز لـ', 'Booking for'),
                ),
                items: profiles
                    .map(
                      (p) => DropdownMenuItem<String>(
                        value: p['id'] as String,
                        child: Text(
                          p['primary'] == true
                              ? tr('نفسي', 'Myself')
                              : p['name'].toString(),
                        ),
                      ),
                    )
                    .toList(),
                onChanged: busy || step == 4
                    ? null
                    : (id) => setState(() {
                        profile = profiles.firstWhere((p) => p['id'] == id);
                        reset();
                        changing = null;
                        mine = false;
                        appointments = [];
                        notice = null;
                      }),
              ),
            if (changing != null)
              Text(tr('تغيير موعد قائم', 'Rescheduling an appointment')),
            if (busy) const LinearProgressIndicator(),
            if (error != null) ...[
              Text(
                error!,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
              if (profile == null)
                TextButton(
                  onPressed: busy ? null : load,
                  child: Text(tr('إعادة المحاولة', 'Try again')),
                ),
            ],
            if (notice != null) Text(notice!),
            if (!mine && step > 0)
              Align(
                alignment: AlignmentDirectional.centerStart,
                child: TextButton(
                  onPressed: busy
                      ? null
                      : () => setState(() {
                          step = step == 4 ? 2 : step - 1;
                          hold = null;
                          error = null;
                        }),
                  child: Text(tr('رجوع', 'Back')),
                ),
              ),
            const SizedBox(height: 12),
            ...content(),
          ],
        ),
      ),
    ),
  );
}
