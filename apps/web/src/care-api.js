// Shared Contract v1 API client helpers (uses the existing api() fetcher from main.jsx).
// Zero endpoints or fields outside Shared Contract v1.

function buildQuery(params) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      sp.set(k, String(v).trim());
    }
  }
  const str = sp.toString();
  return str ? `?${str}` : '';
}

export function createIdempotencyKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `mt-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function createCareApi(api) {
  return {
    home: () => api('/me/home'),
    providers: (params) => api(`/me/providers${buildQuery(params)}`),
    providerDetail: (providerId) => api(`/me/providers/${encodeURIComponent(providerId)}`),
    providerSpecialties: (providerId) =>
      api(`/me/providers/${encodeURIComponent(providerId)}/specialties`),
    providerSpecialtyDoctors: (providerId, specialtyId, params) =>
      api(`/me/providers/${encodeURIComponent(providerId)}/specialties/${encodeURIComponent(specialtyId)}/doctors${buildQuery(params)}`),
    specialties: () => api('/me/specialties'),
    doctors: (params) => api(`/me/doctors${buildQuery(params)}`),
    doctorDetail: (doctorUserId, providerId, specialtyId) =>
      api(`/me/doctors/${encodeURIComponent(doctorUserId)}${buildQuery({ providerId, specialtyId })}`),
    doctorAvailability: (doctorUserId, from, to, providerId, specialtyId) =>
      api(`/me/doctors/${encodeURIComponent(doctorUserId)}/availability${buildQuery({ from, to, providerId, specialtyId })}`),
    appointments: (params) => api(`/me/appointments${buildQuery(params)}`),
    createAppointment: async ({ doctorUserId, providerId, specialtyId = null, slotId, dependentId = null, reason = null }, idempotencyKey) => {
      const key = idempotencyKey || createIdempotencyKey();
      const payloadBody = {
        doctorUserId,
        providerId,
        slotId,
        dependentId: dependentId || null,
        reason: reason?.trim() ? reason.trim() : null,
      };
      if (specialtyId) payloadBody.specialtyId = specialtyId;
      const sendBooking = () =>
        fetch('/v1/me/appointments', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'content-type': 'application/json',
            'X-Portal-Request': '1',
            'Idempotency-Key': key,
          },
          body: JSON.stringify(payloadBody),
        });
      let res = await sendBooking();
      if (res.status === 401) {
        const refreshRes = await fetch('/v1/auth/refresh', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'X-Portal-Request': '1' },
        });
        if (refreshRes.ok) {
          res = await sendBooking();
        }
      }
      const text = await res.text();
      let payload = null;
      try { payload = text ? JSON.parse(text) : null; } catch { payload = null; }
      if (!res.ok) {
        if (res.status === 401) {
          const err = new Error('انتهت جلستك مؤقتاً. تم حفظ اختيارك — أعد تسجيل الدخول ثم أكمل الحجز.');
          err.status = 401;
          err.code = 'SESSION_EXPIRED';
          throw err;
        }
        const err = new Error(payload?.message || payload?.error || 'تعذّر إتمام الحجز. يرجى المحاولة مرة أخرى.');
        err.status = res.status;
        err.code = payload?.message || payload?.error;
        throw err;
      }
      return payload;
    },
    cancelAppointment: (id, reason = null) =>
      api(`/me/appointments/${encodeURIComponent(id)}/cancel`, {
        body: { reason: reason?.trim() ? reason.trim() : null },
      }),
    rescheduleAppointment: (id, slotId) =>
      api(`/me/appointments/${encodeURIComponent(id)}/reschedule`, {
        body: { slotId },
      }),
    documentsFiltered: ({ providerId, dependentId, limit } = {}) =>
      api(`/me/documents${buildQuery({ providerId, dependentId, limit })}`),
    dependents: () => api('/me/dependents'),
  };
}
