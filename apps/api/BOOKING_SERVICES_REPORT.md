# Booking services — Shared Contract v1 + addenda 1 and 2

## Migrations added
- `202612210010_provider_directory`: directory tables and operator-only security-definer writes.
- `202612210011_appointments`: slots, patient-scoped appointments and idempotency, active unique indexes, locked availability creation.
- `202612210012_provider_document_filter`: nullable provider and dependent associations; ownership stays on patientId.
All have rollback scripts; rollback refuses to erase populated booking data. No migration inserts seed records.

## Models added or changed
Provider, Specialty, ProviderSpecialty, DoctorProfile, AvailabilitySlot, Appointment, IdempotencyKey. Document adds only providerId and dependentId per addendum; compound foreign keys bind dependents and booking creator to owning patient. Existing Company/User/Membership/FamilyDependent identities are reused. Existing documents/extraction, review pipeline, dependents, emergency QR, privacy/deletion/support, billing/plans, notifications/VAPID/email, activation gate, company/membership, doctor workspace/directory, lab trends/drug interactions/clinic pass/medical summary/analytics are extended or preserved, not rebuilt.

## Endpoints added
- GET /v1/me/providers — filtered directory and cursor
- GET /v1/me/providers/:providerId — provider, specialties, up to 50 doctors
- GET /v1/me/providers/:providerId/photo — verified image
- GET /v1/me/specialties — active taxonomy
- GET /v1/me/doctors — filtered doctor/provider rows
- GET /v1/me/doctors/:doctorUserId — detail
- GET /v1/me/doctors/:doctorUserId/photo — verified image
- GET /v1/me/doctors/:doctorUserId/availability — open slots, Egyptian calendar dates
- POST /v1/me/appointments — atomic idempotent booking
- GET /v1/me/appointments — filtered history/cursor
- POST /v1/me/appointments/:id/cancel — cutoff, release and alert
- POST /v1/me/appointments/:id/reschedule — atomic same-provider slot replacement
- GET /v1/me/home — scoped counts and previews
- GET /v1/me/documents — existing array with additive filters
- POST /v1/operations/directory/{providers,specialties,doctors} and /:id — authorized create/edit
- POST /v1/operations/directory/{providers,doctors}/:id/photo — validated image upload
- POST /v1/operations/directory/slots — MFA-gated operator/provider admin creation
OpenAPI documents these. Existing /me/dependents and /me/doctors-directory shapes unchanged.

## Provider-to-Company mapping
One independently provisioned Provider per Company (unique companyId); active company and active DOCTOR membership are required. No automatic conversion or invented directory data.

## Contract limitations
Addendum 2: availability includes providerId per slot. Booking requires doctorUserId, providerId and slotId (the existing identifier of the specific slot start); a different facility yields 409 SLOT_FACILITY_MISMATCH. Idempotency includes providerId. Rescheduling preserves provider. Document upload accepts an optional dependentId query parameter and returns 404 for a nonexistent or foreign dependent. Omitting it targets self; responses retain their old fields. Account-wide image deduplication remains in place; duplicate uploads targeting a different profile return 409 rather than silently relabeling data. New doctor-origin documents associate the registered provider; historical unlinked documents remain unlinked. Provider cancel/completion/no-show operations and recurring schedule generation are not defined by this contract.

## Deviations
Dependent deletion returns conflict if linked medical records/bookings exist, preventing data loss or relabeling; account purge removes bookings and releases slots before dependent deletion. The existing activation error is ACCOUNT_NOT_ACTIVATED. Reminders reuse persistent PersonalTask and TASK_REMINDER with generic text, not new external delivery infrastructure. Tests use isolated loopback ports, matching the existing parallel harness. No web/mobile/infra/dependency modifications.

## Tests added and npm test
MT31–MT36 cover directory/auth, availability/overlap, simultaneous booking and idempotency, lifecycle and deletion, persistent notifications, and document filter compatibility. Existing MT24 extended for new deletion dependencies. Pre-addendum-2 full suite: 111 passed, 0 failed; reversible migrations applied and reapplied in disposable PostgreSQL. Final head must pass the same CI before merge.

## Interface notes
Use dependentId, not dependantId. Every write uses existing activation and OIDC rules. Idempotency-Key is required only for creation; display the backend conflict messages. Dates are grouped Africa/Cairo; timestamps are ISO instants. Use the providerId delivered with the selected slot; pass dependentId when uploading for a family member. Do not infer fees.


## Release v2.9.0 — addendum 3
The booking API now follows provider → specialty → doctor. Use the provider-scoped specialty and doctor collection endpoints; doctor card and availability require providerId and also accept specialtyId. Only active doctor memberships contribute to specialty results. Card canBook is derived solely from open slots at the selected facility. Provider photoUrl/address aliases preserve previous fields. Doctor qualifications and yearsOfExperience are nullable, operator-managed values: no invented credentials. The new migration has a rollback that refuses to discard populated fields. Appointment creation requires specialtyId alongside previous providerId, doctorUserId and slotId; wrong facility returns SLOT_FACILITY_MISMATCH, wrong specialty returns SLOT_SPECIALTY_MISMATCH. Reschedule remains same-facility. MT37 exercises the hierarchy and lifecycle through the authenticated HTTP API. The separate interface worktree is not merged here.
