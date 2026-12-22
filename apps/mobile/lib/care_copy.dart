/// Centralized Arabic copy for mediTrust care flows (exact mirror of apps/web/src/care-copy.js).
class CareCopy {
  CareCopy._();

  // Navigation & screen titles
  static const navHome = 'الرئيسية';
  static const navProviders = 'المستشفيات والعيادات';
  static const navSpecialties = 'التخصصات';
  static const navDoctors = 'الأطباء';
  static const navAppointments = 'المواعيد';
  static const navDocuments = 'مركز المستندات';
  static const navDependents = 'ملفات العائلة';

  // Common actions
  static const viewAll = 'عرض الكل';
  static const back = 'رجوع';
  static const retry = 'إعادة المحاولة';
  static const search = 'بحث';
  static const clearFilters = 'مسح التصفية';
  static const cancel = 'إلغاء';
  static const confirm = 'تأكيد';
  static const close = 'إغلاق';
  static const manageDependents = 'إدارة ملفات العائلة';
  static const loading = 'جاري التحميل…';
  static const loadErrorTitle = 'تعذّر تحميل البيانات';
  static const loadErrorBody = 'تحقق من اتصال الإنترنت ثم أعد المحاولة.';
  static const pendingActivationNotice =
      'حسابك بانتظار التفعيل. لا يمكن حجز المواعيد أو تعديل السجل الطبي قبل تفعيل الحساب.';

  // Home
  static const homeSubtitle =
      'موعدك القادم والتقارير بانتظار المراجعة في مكان واحد.';
  static const homeNextAppointment = 'موعدك القادم';
  static const homeNoAppointmentTitle = 'لا يوجد موعد قادم';
  static const homeNoAppointmentBody =
      'يمكنك اختيار تخصص أو طبيب وحجز موعدك القادم مباشرة.';
  static const homeBookAction = 'احجز موعدًا';
  static const homeReportsWaiting = 'تقارير بانتظار المراجعة';
  static const homeUnreadNotifications = 'إشعارات غير مقروءة';
  static const homeUpcomingCount = 'مواعيد قادمة';
  static const homeOpenDocuments = 'فتح المستندات';
  static const homeProvidersSection = 'مقدمو الخدمة';
  static const homeSpecialtiesSection = 'التخصصات الطبية';

  // Providers
  static const providersSubtitle =
      'ابحث عن المستشفيات والعيادات والمعامل ومراكز الأشعة.';
  static const providersSearchPlaceholder = 'ابحث باسم مقدم الخدمة أو المنطقة';
  static const providersAreaLabel = 'المنطقة';
  static const providersAreaAll = 'كل المناطق';
  static const providersTypeLabel = 'نوع الخدمة';
  static const providersTypeAll = 'كل الأنواع';
  static const Map<String, String> providerTypes = {
    'HOSPITAL': 'مستشفى',
    'CLINIC': 'عيادة',
    'LAB': 'معمل تحاليل',
    'RADIOLOGY': 'مركز أشعة',
  };
  static const providerOpen24 = 'يعمل 24 ساعة';
  static const providerHoursByAppointment = 'مواعيد العمل حسب الحجز';
  static const providerEmergencyCall = 'اتصال بالطوارئ';
  static const providerSeeDoctors = 'عرض الأطباء';
  static const providerPhoneLabel = 'الهاتف';
  static const providerAddressLabel = 'العنوان';
  static const providerSpecialtiesLabel = 'التخصصات المتاحة';
  static const providerDoctorsLabel = 'الأطباء';
  static const providersEmptyTitle = 'لا توجد جهات طبية متاحة حاليًا';
  static const providersEmptyBody =
      'جرّب تغيير كلمات البحث أو مسح عوامل التصفية، أو عد لاحقًا عند تفعيل جهات جديدة.';

  // Specialties
  static const specialtiesSubtitle = 'اختر التخصص الطبي لاستعراض الأطباء المتاحين.';
  static const specialtiesSearchPlaceholder = 'ابحث باسم التخصص';
  static String specialtiesDoctorCount(int count) => '$count طبيب';
  static const specialtiesEmptyTitle = 'لا توجد تخصصات مطابقة';
  static const specialtiesEmptyBody =
      'جرّب البحث باسم آخر أو امسح مربع البحث لعرض جميع التخصصات.';

  // Doctors
  static const doctorsSubtitle = 'تصفّح الأطباء المتاحين واختر الوقت المناسب لك.';
  static const doctorsSearchPlaceholder = 'ابحث باسم الطبيب';
  static const doctorsNextAvailable = 'أقرب موعد متاح';
  static const doctorsNoSlotYet = 'لا توجد مواعيد متاحة حاليًا';
  static const doctorsBookButton = 'احجز موعدًا';
  static const doctorsBioLabel = 'نبذة عن الطبيب';
  static const doctorsLanguagesLabel = 'اللغات';
  static const doctorsProvidersLabel = 'الجهات الطبية';
  static const doctorsEmptyTitle = 'لا يوجد أطباء مطابقون';
  static const doctorsEmptyBody =
      'جرّب إزالة التصفية بالتخصص أو الجهة الطبية لعرض قائمة الأطباء المتاحين.';

  // Booking (Contract Addendum 3 hierarchical flow)
  static const bookingTitle = 'حجز موعد';
  static const hierarchyStepFacility = 'اختر المستشفى أو العيادة';
  static const hierarchyStepSpecialty = 'اختر التخصص';
  static const hierarchyStepDoctor = 'اختر الطبيب';
  static const hierarchyNoFacilitiesTitle = 'لا توجد منشآت طبية متاحة حاليًا';
  static const hierarchyNoFacilitiesBody =
      'لا توجد مستشفيات أو عيادات مفعّلة للحجز في الوقت الحالي.';
  static const hierarchyNoSpecialtiesTitle =
      'لا توجد تخصصات متاحة في هذا المستشفى';
  static const hierarchyNoSpecialtiesBody =
      'اختر منشأة طبية أخرى لعرض التخصصات المتاحة بها.';
  static const hierarchyNoDoctorsTitle = 'لا يوجد أطباء في هذا التخصص';
  static const hierarchyNoDoctorsBody =
      'اختر تخصصًا آخر في هذه المنشأة لعرض الأطباء المتاحين.';
  static const doctorQualificationsLabel = 'المؤهلات العلمية';
  static const doctorExperienceLabel = 'سنوات الخبرة';
  static String doctorExperienceYears(int years) => '$years سنة خبرة';
  static const doctorFacilityLabel = 'المنشأة الطبية';
  static const doctorNoSlotsAtFacility =
      'لا توجد مواعيد متاحة لهذا الطبيب في هذه المنشأة حاليًا.';
  static const doctorNoSpecialtyCannotBook =
      'لا يمكن حجز موعد مع هذا الطبيب حاليًا لعدم تسجيل تخصص طبي له.';
  static const bookingPickDay = 'اختر اليوم';
  static const bookingPickSlot = 'اختر الوقت المتاح';
  static const bookingNoSlotsTitle = 'لا توجد أوقات متاحة في هذه الفترة';
  static const bookingNoSlotsBody =
      'اختر يومًا آخر أو تصفّح طبيبًا آخر في نفس التخصص.';
  static const bookingForWhom = 'الموعد لصالح';
  static const bookingSelf = 'أنا (صاحب الحساب)';
  static const bookingReasonLabel = 'سبب الزيارة (اختياري)';
  static const bookingReasonHint = 'حتى 280 حرفًا بدون تفاصيل حساسة.';
  static const bookingCutoffNotice =
      'يمكن إلغاء أو تعديل الموعد قبل موعده بـ 120 دقيقة على الأقل.';
  static const bookingConfirmButton = 'تأكيد الحجز';
  static const bookingConfirmedTitle = 'تم تأكيد موعدك';
  static const bookingConfirmedBody =
      'يمكنك متابعة تفاصيل الموعد أو تعديله من قسم المواعيد.';
  static const bookingViewAppointments = 'عرض مواعيدي';
  static const bookingSelectSlotFirst = 'يرجى اختيار وقت متاح قبل التأكيد.';
  static const bookingReasonTooLong =
      'سبب الزيارة يجب ألا يتجاوز 280 حرفًا.';

  // Appointments
  static const appointmentsSubtitle = 'تابع مواعيدك القادمة والسابقة والملغاة.';
  static const appointmentsTabUpcoming = 'القادمة';
  static const appointmentsTabPast = 'السابقة';
  static const appointmentsTabCancelled = 'الملغاة';
  static const appointmentsEmptyUpcomingTitle = 'لا توجد مواعيد قادمة';
  static const appointmentsEmptyUpcomingBody =
      'ابدأ باختيار طبيب وحجز موعدك الأول.';
  static const appointmentsEmptyPastTitle = 'لا توجد مواعيد سابقة';
  static const appointmentsEmptyPastBody =
      'ستظهر زياراتك المكتملة هنا بعد انتهائها.';
  static const appointmentsEmptyCancelledTitle = 'لا توجد مواعيد ملغاة';
  static const appointmentsEmptyCancelledBody =
      'ستظهر هنا أي مواعيد تم إلغاؤها مع سبب الإلغاء.';
  static const Map<String, String> appointmentStatuses = {
    'CONFIRMED': 'مؤكّد',
    'CANCELLED_BY_PATIENT': 'ملغى من المريض',
    'CANCELLED_BY_PROVIDER': 'ملغى من الجهة الطبية',
    'COMPLETED': 'مكتمل',
    'NO_SHOW': 'لم يحضر',
  };
  static const appointmentCancelButton = 'إلغاء الموعد';
  static const appointmentRescheduleButton = 'تعديل الموعد';
  static const appointmentCancelTitle = 'تأكيد إلغاء الموعد';
  static const appointmentCancelReasonLabel = 'سبب الإلغاء (اختياري)';
  static const appointmentCancelConfirm = 'تأكيد الإلغاء';
  static const appointmentRescheduleTitle = 'اختيار موعد جديد';
  static const appointmentRescheduleConfirm = 'تأكيد التعديل';
  static String appointmentMinutesLabel(int mins) => '$mins دقيقة';

  // Documents filter
  static const documentsProviderFilter = 'الجهة الطبية';
  static const documentsProviderAll = 'كل الجهات';

  // Dependents switcher
  static const dependentSwitcherLabel = 'عرض بيانات';
  static const dependentAll = 'الكل';

  // Contract error codes (A3 & A6)
  static const Map<String, String> errors = {
    'SLOT_UNAVAILABLE': 'هذا الموعد لم يعد متاحًا. يرجى اختيار وقت آخر.',
    'SLOT_FACILITY_MISMATCH':
        'هذا الموعد لا يتبع نفس المنشأة الطبية المحددة. يرجى اختيار وقت آخر.',
    'SLOT_SPECIALTY_MISMATCH':
        'هذا الموعد لا يتبع التخصص الطبي المحدد. يرجى اختيار طبيب أو وقت آخر.',
    'APPOINTMENT_NOT_CANCELLABLE':
        'لا يمكن إلغاء أو تعديل هذا الموعد بعد انتهاء المهلة المسموحة أو بعد تغيّر حالته.',
    'DEPENDENT_NOT_OWNED': 'ملف العائلة المحدد غير مرتبط بحسابك.',
    'DOCTOR_NOT_FOUND': 'لم يتم العثور على بيانات هذا الطبيب.',
    'PROVIDER_NOT_ACTIVE': 'هذه الجهة الطبية غير نشطة حاليًا.',
    'IDEMPOTENCY_KEY_REUSED':
        'تم إرسال طلب مطابق ببيانات مختلفة. يرجى المحاولة من جديد.',
    'ACCOUNT_NOT_ACTIVATED':
        'حسابك بانتظار التفعيل. لا يمكن تنفيذ هذه العملية قبل تفعيل الحساب.',
  };

  static String errorMessage(Object err) {
    final text = err.toString().replaceFirst(RegExp(r'^Exception:\s*'), '').trim();
    for (final entry in errors.entries) {
      if (text.contains(entry.key)) return entry.value;
    }
    return text.replaceFirst('RequestError(', '').replaceAll(')', '').trim().isEmpty
        ? loadErrorBody
        : text;
  }

  /// Current calendar date in Africa/Cairo (reuses _cairoWallClock).
  static DateTime cairoToday() {
    final cairo = _cairoWallClock(DateTime.now().toUtc().toIso8601String())!;
    return DateTime.utc(cairo.year, cairo.month, cairo.day);
  }

  /// Parse an ISO timestamp into Cairo wall-clock (year, month, day, hour, minute)
  /// without ever converting to the device's local timezone.
  /// Honors explicit +HH:MM/-HH:MM offset in the string (per contract A5),
  /// and applies Africa/Cairo DST (UTC+3 last Friday of April → last Thursday of October, else UTC+2) for UTC/Z strings.
  static DateTime? _cairoWallClock(String? iso) {
    if (iso == null || iso.isEmpty) return null;
    final offsetMatch = RegExp(
      r'^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?([+-])(\d{2}):(\d{2})$',
    ).firstMatch(iso.trim());
    if (offsetMatch != null) {
      return DateTime.utc(
        int.parse(offsetMatch.group(1)!),
        int.parse(offsetMatch.group(2)!),
        int.parse(offsetMatch.group(3)!),
        int.parse(offsetMatch.group(4)!),
        int.parse(offsetMatch.group(5)!),
      );
    }
    final parsed = DateTime.tryParse(iso)?.toUtc();
    if (parsed == null) return null;
    final offsetHours = _isCairoDst(parsed) ? 3 : 2;
    return parsed.add(Duration(hours: offsetHours));
  }

  static bool _isCairoDst(DateTime utc) {
    final year = utc.year;
    final lastAprDay = DateTime.utc(year, 4, 30);
    final aprOffset = (lastAprDay.weekday - DateTime.friday + 7) % 7;
    final dstStartUtc =
        DateTime.utc(year, 4, 30 - aprOffset, 0).subtract(const Duration(hours: 2));
    final lastOctDay = DateTime.utc(year, 10, 31);
    final octOffset = (lastOctDay.weekday - DateTime.thursday + 7) % 7;
    final dstEndUtc =
        DateTime.utc(year, 10, 31 - octOffset, 24).subtract(const Duration(hours: 3));
    return !utc.isBefore(dstStartUtc) && utc.isBefore(dstEndUtc);
  }

  static String formatDate(String? iso) {
    if (iso == null || iso.isEmpty) return '—';
    final dateOnly = RegExp(r'^(\d{4})-(\d{2})-(\d{2})$').firstMatch(iso);
    if (dateOnly != null) {
      return '${dateOnly.group(3)}/${dateOnly.group(2)}/${dateOnly.group(1)}';
    }
    final d = _cairoWallClock(iso);
    if (d == null) return '—';
    final dd = d.day.toString().padLeft(2, '0');
    final mm = d.month.toString().padLeft(2, '0');
    return '$dd/$mm/${d.year}';
  }

  static String formatTime(String? iso) {
    if (iso == null || iso.isEmpty) return '—';
    final d = _cairoWallClock(iso);
    if (d == null) return '—';
    final hh = d.hour.toString().padLeft(2, '0');
    final min = d.minute.toString().padLeft(2, '0');
    return '$hh:$min';
  }

  static String formatDateTime(String? iso) {
    if (iso == null || iso.isEmpty) return '—';
    return '${formatDate(iso)} ${formatTime(iso)}';
  }

  static String initials(String? name) {
    if (name == null || name.trim().isEmpty) return 'ط';
    final parts = name.trim().split(RegExp(r'\s+')).where((e) => e.isNotEmpty).toList();
    if (parts.isEmpty) return 'ط';
    if (parts.length == 1) {
      return parts.first.length >= 2 ? parts.first.substring(0, 2) : parts.first;
    }
    return '${parts[0][0]}${parts[1][0]}';
  }
}
