// Centralized Arabic copy for mediTrust care flows (mirror of apps/mobile/lib/care_copy.dart).
// Kept in one file per platform so React and Flutter render identical strings.

export const CARE_COPY = {
  // Navigation & screen titles
  navHome: 'الرئيسية',
  navProviders: 'المستشفيات والعيادات',
  navSpecialties: 'التخصصات',
  navDoctors: 'الأطباء',
  navAppointments: 'المواعيد',
  navDocuments: 'مركز المستندات',
  navDependents: 'ملفات العائلة',

  // Common actions
  viewAll: 'عرض الكل',
  back: 'رجوع',
  retry: 'إعادة المحاولة',
  search: 'بحث',
  clearFilters: 'مسح التصفية',
  cancel: 'إلغاء',
  confirm: 'تأكيد',
  close: 'إغلاق',
  manageDependents: 'إدارة ملفات العائلة',
  loading: 'جاري التحميل…',
  loadErrorTitle: 'تعذّر تحميل البيانات',
  loadErrorBody: 'تحقق من اتصال الإنترنت ثم أعد المحاولة.',
  pendingActivationNotice:
    'حسابك بانتظار التفعيل. لا يمكن حجز المواعيد أو تعديل السجل الطبي قبل تفعيل الحساب.',

  // Home (7.1)
  homeSubtitle: 'موعدك القادم والتقارير بانتظار المراجعة في مكان واحد.',
  homeNextAppointment: 'موعدك القادم',
  homeNoAppointmentTitle: 'لا يوجد موعد قادم',
  homeNoAppointmentBody: 'يمكنك اختيار تخصص أو طبيب وحجز موعدك القادم مباشرة.',
  homeBookAction: 'احجز موعدًا',
  homeReportsWaiting: 'تقارير بانتظار المراجعة',
  homeUnreadNotifications: 'إشعارات غير مقروءة',
  homeUpcomingCount: 'مواعيد قادمة',
  homeOpenDocuments: 'فتح المستندات',
  homeProvidersSection: 'مقدمو الخدمة',
  homeSpecialtiesSection: 'التخصصات الطبية',

  // Providers (7.2 & 7.3)
  providersSubtitle: 'ابحث عن المستشفيات والعيادات والمعامل ومراكز الأشعة.',
  providersSearchPlaceholder: 'ابحث باسم مقدم الخدمة أو المنطقة',
  providersAreaLabel: 'المنطقة',
  providersAreaAll: 'كل المناطق',
  providersTypeLabel: 'نوع الخدمة',
  providersTypeAll: 'كل الأنواع',
  providerTypes: {
    HOSPITAL: 'مستشفى',
    CLINIC: 'عيادة',
    LAB: 'معمل تحاليل',
    RADIOLOGY: 'مركز أشعة',
  },
  providerOpen24: 'يعمل 24 ساعة',
  providerHoursByAppointment: 'غير مفتوح 24 ساعة',
  providerEmergencyCall: 'اتصال بالطوارئ',
  providerSeeDoctors: 'عرض الأطباء',
  providerPhoneLabel: 'الهاتف',
  providerAddressLabel: 'العنوان',
  providerSpecialtiesLabel: 'التخصصات المتاحة',
  providerDoctorsLabel: 'الأطباء',
  providersEmptyTitle: 'لا توجد جهات طبية متاحة حاليًا',
  providersEmptyBody: 'جرّب تغيير كلمات البحث أو مسح عوامل التصفية، أو عد لاحقًا عند تفعيل جهات جديدة.',

  // Specialties (7.4)
  specialtiesSubtitle: 'اختر التخصص الطبي لاستعراض الأطباء المتاحين.',
  specialtiesSearchPlaceholder: 'ابحث باسم التخصص',
  specialtiesDoctorCount: (count) => `${count} طبيب`,
  specialtiesEmptyTitle: 'لا توجد تخصصات مطابقة',
  specialtiesEmptyBody: 'جرّب البحث باسم آخر أو امسح مربع البحث لعرض جميع التخصصات.',

  // Doctors (7.5 & 7.6)
  doctorsSubtitle: 'تصفّح الأطباء المتاحين واختر الوقت المناسب لك.',
  doctorsSearchPlaceholder: 'ابحث باسم الطبيب',
  doctorsNextAvailable: 'أقرب موعد متاح',
  doctorsNoSlotYet: 'لا توجد مواعيد متاحة حاليًا',
  doctorsBookButton: 'احجز موعدًا',
  doctorsBioLabel: 'نبذة عن الطبيب',
  doctorsLanguagesLabel: 'اللغات',
  doctorsProvidersLabel: 'الجهات الطبية',
  doctorsEmptyTitle: 'لا يوجد أطباء مطابقون',
  doctorsEmptyBody: 'جرّب إزالة التصفية بالتخصص أو الجهة الطبية لعرض قائمة الأطباء المتاحين.',

  // Booking (7.7 & Contract Addendum 3 hierarchical flow)
  bookingTitle: 'حجز موعد',
  hierarchyStepFacility: 'اختر المستشفى أو العيادة',
  hierarchyStepSpecialty: 'اختر التخصص',
  hierarchyStepDoctor: 'اختر الطبيب',
  hierarchyNoFacilitiesTitle: 'لا توجد منشآت طبية متاحة حاليًا',
  hierarchyNoFacilitiesBody: 'لا توجد مستشفيات أو عيادات مفعّلة للحجز في الوقت الحالي.',
  hierarchyNoSpecialtiesTitle: 'لا توجد تخصصات متاحة في هذا المستشفى',
  hierarchyNoSpecialtiesBody: 'اختر منشأة طبية أخرى لعرض التخصصات المتاحة بها.',
  hierarchyNoDoctorsTitle: 'لا يوجد أطباء في هذا التخصص',
  hierarchyNoDoctorsBody: 'اختر تخصصًا آخر في هذه المنشأة لعرض الأطباء المتاحين.',
  doctorQualificationsLabel: 'المؤهلات العلمية',
  doctorExperienceLabel: 'سنوات الخبرة',
  doctorExperienceYears: (years) => `${years} سنة خبرة`,
  doctorFacilityLabel: 'المنشأة الطبية',
  doctorNoSlotsAtFacility: 'لا توجد مواعيد متاحة لهذا الطبيب في هذه المنشأة حاليًا.',
  doctorNoSpecialtyCannotBook:
    'لا يمكن حجز موعد مع هذا الطبيب حاليًا لعدم تسجيل تخصص طبي له.',
  bookingPickDay: 'اختر اليوم',
  bookingPickSlot: 'اختر الوقت المتاح',
  bookingNoSlotsTitle: 'لا توجد أوقات متاحة في هذه الفترة',
  bookingNoSlotsBody: 'اختر يومًا آخر أو تصفّح طبيبًا آخر في نفس التخصص.',
  bookingForWhom: 'الموعد لصالح',
  bookingSelf: 'أنا (صاحب الحساب)',
  bookingReasonLabel: 'سبب الزيارة (اختياري)',
  bookingReasonHint: 'حتى 280 حرفًا بدون تفاصيل حساسة.',
  bookingCutoffNotice:
    'يمكن إلغاء أو تعديل الموعد قبل موعده بـ 120 دقيقة على الأقل.',
  bookingConfirmButton: 'تأكيد الحجز',
  bookingConfirmedTitle: 'تم تأكيد موعدك',
  bookingConfirmedBody: 'يمكنك متابعة تفاصيل الموعد أو تعديله من قسم المواعيد.',
  bookingViewAppointments: 'عرض مواعيدي',
  bookingSelectSlotFirst: 'يرجى اختيار وقت متاح قبل التأكيد.',
  bookingReasonTooLong: 'سبب الزيارة يجب ألا يتجاوز 280 حرفًا.',

  // Appointments (7.8)
  appointmentsSubtitle: 'تابع مواعيدك القادمة والسابقة والملغاة.',
  appointmentsTabUpcoming: 'القادمة',
  appointmentsTabPast: 'السابقة',
  appointmentsTabCancelled: 'الملغاة',
  appointmentsEmptyUpcomingTitle: 'لا توجد مواعيد قادمة',
  appointmentsEmptyUpcomingBody: 'ابدأ باختيار طبيب وحجز موعدك الأول.',
  appointmentsEmptyPastTitle: 'لا توجد مواعيد سابقة',
  appointmentsEmptyPastBody: 'ستظهر زياراتك المكتملة هنا بعد انتهائها.',
  appointmentsEmptyCancelledTitle: 'لا توجد مواعيد ملغاة',
  appointmentsEmptyCancelledBody: 'ستظهر هنا أي مواعيد تم إلغاؤها مع سبب الإلغاء.',
  appointmentStatuses: {
    CONFIRMED: 'مؤكّد',
    CANCELLED_BY_PATIENT: 'ملغى من المريض',
    CANCELLED_BY_PROVIDER: 'ملغى من الجهة الطبية',
    COMPLETED: 'مكتمل',
    NO_SHOW: 'لم يحضر',
  },
  appointmentCancelButton: 'إلغاء الموعد',
  appointmentRescheduleButton: 'تعديل الموعد',
  appointmentCancelTitle: 'تأكيد إلغاء الموعد',
  appointmentCancelReasonLabel: 'سبب الإلغاء (اختياري)',
  appointmentCancelConfirm: 'تأكيد الإلغاء',
  appointmentRescheduleTitle: 'اختيار موعد جديد',
  appointmentRescheduleConfirm: 'تأكيد التعديل',
  appointmentMinutesLabel: (mins) => `${mins} دقيقة`,
  appointmentReferenceLabel: 'رقم الحجز',

  // Documents filter (7.9)
  documentsProviderFilter: 'الجهة الطبية',
  documentsProviderAll: 'كل الجهات',

  // Dependents switcher (7.10)
  dependentSwitcherLabel: 'عرض بيانات',
  dependentAll: 'الكل',

  // Contract error codes (A3 & A6)
  errors: {
    SLOT_UNAVAILABLE: 'هذا الموعد لم يعد متاحًا. يرجى اختيار وقت آخر.',
    SLOT_FACILITY_MISMATCH:
      'هذا الموعد لا يتبع نفس المنشأة الطبية المحددة. يرجى اختيار وقت آخر.',
    SLOT_SPECIALTY_MISMATCH:
      'هذا الموعد لا يتبع التخصص الطبي المحدد. يرجى اختيار طبيب أو وقت آخر.',
    APPOINTMENT_NOT_CANCELLABLE:
      'لا يمكن إلغاء أو تعديل هذا الموعد بعد انتهاء المهلة المسموحة أو بعد تغيّر حالته.',
    DEPENDENT_NOT_OWNED: 'ملف العائلة المحدد غير مرتبط بحسابك.',
    DOCTOR_NOT_FOUND: 'لم يتم العثور على بيانات هذا الطبيب.',
    PROVIDER_NOT_ACTIVE: 'هذه الجهة الطبية غير نشطة حاليًا.',
    IDEMPOTENCY_KEY_REUSED: 'تم إرسال طلب مطابق ببيانات مختلفة. يرجى المحاولة من جديد.',
    ACCOUNT_NOT_ACTIVATED:
      'حسابك بانتظار التفعيل. لا يمكن تنفيذ هذه العملية قبل تفعيل الحساب.',
  },
};

function matchCareErrorCode(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (CARE_COPY.errors[trimmed]) return CARE_COPY.errors[trimmed];
  for (const [key, msg] of Object.entries(CARE_COPY.errors)) {
    if (trimmed.startsWith(`${key} `) || trimmed.startsWith(`${key}(`) || trimmed.startsWith(`${key}:`)) {
      return msg;
    }
  }
  return null;
}

export function careErrorMessage(err) {
  const fromCode = matchCareErrorCode(err?.code || err?.error);
  if (fromCode) return fromCode;
  const fromMsg = matchCareErrorCode(err?.message);
  if (fromMsg) return fromMsg;
  return err?.message || CARE_COPY.loadErrorBody;
}

// Match the repository's existing date formatting convention (dd/MM/yyyy HH:mm, ar-EG Latin numerals).
export const careNumber = new Intl.NumberFormat('ar-EG-u-nu-latn');

const cairoDateFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Cairo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});
const cairoTimeFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Cairo',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function formatCareDate(iso) {
  if (!iso) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso));
  if (match) return `${match[3]}/${match[2]}/${match[1]}`;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return cairoDateFmt.format(d);
}

export function formatCareTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return cairoTimeFmt.format(d);
}

export function formatCareDateTime(iso) {
  if (!iso) return '—';
  return `${formatCareDate(iso)} ${formatCareTime(iso)}`;
}

export function getInitials(name) {
  if (!name || typeof name !== 'string') return 'ط';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ط';
  if (parts.length === 1) return parts[0].slice(0, 2);
  return `${parts[0][0]}${parts[1][0]}`;
}
