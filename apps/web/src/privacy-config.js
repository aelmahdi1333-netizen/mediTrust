// Fallback privacy policy constants (MT-23 / MT-24); live values are loaded from /v1/privacy-config.
// NOTE: Retention periods are pending legal review.
export const DEFAULT_PRIVACY_CONFIG = {
  dataController: '[LEGAL ENTITY NAME], [REGISTERED ADDRESS]',
  privacyContact: 'privacy@[DOMAIN]',
  deletionSlaDays: 30,
  retention: {
    medicalRecordsAndDocuments: {
      labelAr: 'المستندات الطبية وبنود السجل الصحي: 5 سنوات من آخر زيارة للمريض',
    },
    auditLog: {
      labelAr: 'سجل التدقيق والعمليات: 12 شهراً',
    },
    authAndSessionLogs: {
      labelAr: 'سجلات المصادقة والجلسات: 90 يوماً',
    },
    supportTickets: {
      labelAr: 'تذاكر الدعم الفني: 24 شهراً',
    },
    accountDeletion: {
      labelAr: 'بيانات الحساب بعد طلب الحذف: تُمحى خلال 30 يوماً، وتُمحى النسخ الاحتياطية في دورة الـ 30 يوماً التالية',
    },
  },
  subProcessors: [
    { roleAr: 'الاستضافة السحابية وتخزين الملفات المشفّرة' },
    { roleAr: 'مزود الذكاء الاصطناعي لاستخراج نصوص المستندات (عند تفعيله بموافقتك)' },
  ],
};
