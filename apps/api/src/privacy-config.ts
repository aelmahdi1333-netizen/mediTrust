/**
 * Centralized privacy, retention, and account-deletion configuration constants (MT-23 / MT-24).
 * NOTE: All retention periods below are pending legal review.
 */
export const PRIVACY_DEFAULTS = {
  // Retention periods are pending legal review.
  retention: {
    medicalRecordsAndDocumentsYearsFromLastVisit: 5,
    auditLogMonths: 12,
    authAndSessionLogsDays: 90,
    supportTicketsMonths: 24,
    accountDeletionPurgeDays: 30,
    backupPurgeCycleDays: 30,
  },
  deletionSlaDays: 30,
} as const;

function cleanConfiguredValue(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value || /\[[^\]]+\]/.test(value)) return null;
  return value;
}

export function getPrivacyConfig() {
  // Retention periods are pending legal review.
  return {
    dataController: cleanConfiguredValue(process.env.PRIVACY_DATA_CONTROLLER),
    privacyContact: cleanConfiguredValue(process.env.PRIVACY_CONTACT_EMAIL),
    deletionSlaDays: PRIVACY_DEFAULTS.deletionSlaDays,
    retention: {
      medicalRecordsAndDocuments: {
        yearsFromLastVisit: PRIVACY_DEFAULTS.retention.medicalRecordsAndDocumentsYearsFromLastVisit,
        labelAr: 'المستندات الطبية وبنود السجل الصحي: 5 سنوات من آخر زيارة للمريض',
        labelEn: "Medical documents and record entries: 5 years from the patient's last visit",
      },
      auditLog: {
        months: PRIVACY_DEFAULTS.retention.auditLogMonths,
        labelAr: 'سجل التدقيق والعمليات: 12 شهراً',
        labelEn: 'Audit log: 12 months',
      },
      authAndSessionLogs: {
        days: PRIVACY_DEFAULTS.retention.authAndSessionLogsDays,
        labelAr: 'سجلات المصادقة والجلسات: 90 يوماً',
        labelEn: 'Authentication and session logs: 90 days',
      },
      supportTickets: {
        months: PRIVACY_DEFAULTS.retention.supportTicketsMonths,
        labelAr: 'تذاكر الدعم الفني: 24 شهراً',
        labelEn: 'Support tickets: 24 months',
      },
      accountDeletion: {
        purgeDays: PRIVACY_DEFAULTS.retention.accountDeletionPurgeDays,
        backupCycleDays: PRIVACY_DEFAULTS.retention.backupPurgeCycleDays,
        labelAr: 'بيانات الحساب بعد طلب الحذف: تُمحى خلال 30 يوماً، وتُمحى النسخ الاحتياطية في دورة الـ 30 يوماً التالية',
        labelEn: 'Account data after deletion request: purged within 30 days, with backups purged on the next 30-day cycle',
      },
    },
    subProcessors: [
      { roleAr: 'الاستضافة السحابية وتخزين الملفات المشفّرة', roleEn: 'Cloud hosting and encrypted object storage' },
      { roleAr: 'مزود الذكاء الاصطناعي لاستخراج نصوص المستندات (عند تفعيله بموافقتك)', roleEn: 'AI document extraction provider (when enabled with consent)' },
    ],
  };
}
