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
    specialties: () => api('/me/specialties'),
    doctors: (params) => api(`/me/doctors${buildQuery(params)}`),
    doctorDetail: (doctorUserId) => api(`/me/doctors/${encodeURIComponent(doctorUserId)}`),
    doctorAvailability: (doctorUserId, from, to) =>
      api(`/me/doctors/${encodeURIComponent(doctorUserId)}/availability${buildQuery({ from, to })}`),
    appointments: (params) => api(`/me/appointments${buildQuery(params)}`),
    createAppointment: async ({ doctorUserId, slotId, dependentId = null, reason = null }, idempotencyKey) => {
      const key = idempotencyKey || createIdempotencyKey();
      const res = await fetch('/v1/me/appointments', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'content-type': 'application/json',
          'Idempotency-Key': key,
        },
        body: JSON.stringify({
          doctorUserId,
          slotId,
          dependentId: dependentId || null,
          reason: reason?.trim() ? reason.trim() : null,
        }),
      });
      const text = await res.text();
      let payload = null;
      try { payload = text ? JSON.parse(text) : null; } catch { payload = null; }
      if (!res.ok) {
        const err = new Error(payload?.message || payload?.error || 'Request failed');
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
