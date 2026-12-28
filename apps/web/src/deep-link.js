// Pure helpers for deep-link routing, booking reference formatting, and reschedule day selection.

const VALID_WORKSPACES = new Set([
  'individual',
  'company',
  'operations',
  'doctor',
  'callcenter',
]);

const INDIVIDUAL_PAGES = new Set([
  'overview',
  'timeline',
  'emergency',
  'providers',
  'specialties',
  'doctors',
  'appointments',
  'documents',
  'dependents',
  'tasks',
  'activity',
  'membership',
  'booking-flow',
]);

const COMMON_PAGES = new Set(['account', 'support']);

const PATH_PRESETS = {
  '/individual': {
    workspace: 'individual',
    page: 'overview',
    slideIndex: 0,
    label: 'مساحة الأفراد والملف الطبي',
  },
  '/emergency-card': {
    workspace: 'individual',
    page: 'emergency',
    slideIndex: 1,
    label: 'بطاقة الطوارئ وبطاقة QR للعيادة',
  },
  '/organizations': {
    workspace: 'company',
    page: 'overview',
    slideIndex: 2,
    label: 'مساحة الشركات والمستشفيات',
  },
};

export function resolveDeepLink(pathname = '/', search = '') {
  const normalizedPath = String(pathname || '/').replace(/\/+$/, '') || '/';
  const preset = PATH_PRESETS[normalizedPath] || null;
  const query = new URLSearchParams(search || '');
  const requestedWorkspace = query.get('workspace');
  const requestedPage = query.get('page');

  const invalidWorkspace =
    requestedWorkspace && !VALID_WORKSPACES.has(requestedWorkspace)
      ? requestedWorkspace
      : null;

  const workspace = VALID_WORKSPACES.has(requestedWorkspace)
    ? requestedWorkspace
    : invalidWorkspace
      ? null
      : (preset?.workspace ?? null);

  const effectiveWorkspace = workspace || 'individual';
  const validPage = (candidate) =>
    Boolean(candidate) &&
    (COMMON_PAGES.has(candidate) ||
      (effectiveWorkspace === 'individual' && INDIVIDUAL_PAGES.has(candidate)));

  const page = validPage(requestedPage)
    ? requestedPage
    : validPage(preset?.page)
      ? preset.page
      : 'overview';

  const loginParams = new URLSearchParams();
  if (workspace) loginParams.set('mode', workspace);
  if (page && page !== 'overview') loginParams.set('page', page);
  const loginQuery = loginParams.toString();

  return {
    pathname: normalizedPath,
    workspace,
    invalidWorkspace,
    page,
    slideIndex: preset?.slideIndex ?? 0,
    label: preset?.label ?? null,
    isDeepLink: Boolean(preset),
    loginHref: loginQuery ? `/v1/auth/login?${loginQuery}` : '/v1/auth/login',
  };
}

export function formatBookingReference(appointmentId) {
  if (!appointmentId) return '';
  const clean = String(appointmentId).replace(/[^a-zA-Z0-9]/g, '').slice(0, 8).toUpperCase();
  return clean ? `MT-${clean}` : '';
}

export function resolveRescheduleDay(appointment, availDays = []) {
  if (!Array.isArray(availDays) || !availDays.length) return '';
  const ts = appointment?.scheduledFor || appointment?.startsAt || '';
  if (ts) {
    try {
      const currentDay = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Africa/Cairo',
      }).format(new Date(ts));
      const matched = availDays.find((d) => d.date === currentDay);
      if (matched) return matched.date;
    } catch {
      // Fall back to first available day
    }
  }
  return availDays[0].date || '';
}
