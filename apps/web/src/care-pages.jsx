import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createCareApi, createIdempotencyKey } from './care-api.js';
import { CARE_COPY, careErrorMessage, careNumber, formatCareDateTime } from './care-copy.js';
import { resolveRescheduleDay } from './deep-link.js';
import {
  MtAppBar,
  MtAppointmentCard,
  MtAvatar,
  MtButton,
  MtCard,
  MtChip,
  MtDependentSwitcher,
  MtEmptyState,
  MtErrorState,
  MtFacilityCard,
  MtFormField,
  MtIcon,
  MtListRow,
  MtLoadingState,
  MtScreenTitle,
  MtSectionHead,
  MtSlotPicker,
  MtSpecialtyTile,
  MtStatusChip,
} from './care-components.jsx';

const cairoIsoDateFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function toCairoDateInput(d) {
  return cairoIsoDateFmt.format(d);
}

function defaultRange() {
  const from = new Date();
  const to = new Date(from.getTime() + 30 * 86_400_000);
  return { from: toCairoDateInput(from), to: toCairoDateInput(to) };
}

async function fetchAllPages(fetchPage) {
  const collected = [];
  let cursor = undefined;
  for (let i = 0; i < 10; i++) {
    const res = await fetchPage({ limit: 50, cursor });
    const items = Array.isArray(res?.items) ? res.items : (Array.isArray(res) ? res : []);
    collected.push(...items);
    cursor = res?.nextCursor || null;
    if (!cursor) break;
  }
  return collected;
}

function dedupeSpecialties(list = []) {
  const byName = new Map();
  for (const item of list) {
    const key = String(item?.nameAr || item?.nameEn || item?.id || '').trim().toLowerCase();
    const count = Number(item?.doctorCount || 0);
    const prev = byName.get(key);
    if (!prev) {
      byName.set(key, { ...item, doctorCount: count });
    } else {
      const mergedCount = prev.doctorCount + count;
      const winner = count > prev.doctorCount ? item : prev;
      byName.set(key, { ...winner, doctorCount: mergedCount });
    }
  }
  const merged = [...byName.values()];
  const activeOnly = merged.filter((s) => (s.doctorCount || 0) > 0);
  return activeOnly.length ? activeOnly : merged;
}

// 7.1 Home — single call to GET /v1/me/home, no carousel.
export function CareHomePage({ api, navigate, onOpenProvider, onOpenSpecialty, dependents = [], selectedDependent, onSelectDependent }) {
  const care = useMemo(() => createCareApi(api), [api]);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = () => {
    setLoading(true);
    setError(null);
    care.home()
      .then((res) => setData(res))
      .catch((err) => setError(careErrorMessage(err)))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, [api, selectedDependent]);

  if (loading) return <MtLoadingState />;
  if (error) return <MtErrorState message={error} onRetry={load} />;

  const counts = data?.counts || { documentsReadyForReview: 0, unreadNotifications: 0, upcomingAppointments: 0 };
  const providers = data?.providers || [];
  const specialties = dedupeSpecialties(data?.specialties || []);

  return (
    <div className="mt-page">
      <MtScreenTitle
        title={CARE_COPY.navHome}
        subtitle={CARE_COPY.homeSubtitle}
        action={(
          <MtButton variant="raised" onClick={() => navigate('booking-flow')}>
            {CARE_COPY.homeBookAction}
          </MtButton>
        )}
      />

      <MtDependentSwitcher
        dependents={dependents}
        value={selectedDependent}
        onChange={onSelectDependent}
        onManage={() => navigate('dependents')}
      />

      <MtSectionHead
        label={CARE_COPY.homeNextAppointment}
        onViewAll={() => navigate('appointments')}
      />
      {data?.nextAppointment ? (
        <MtAppointmentCard appointment={data.nextAppointment} />
      ) : (
        <MtEmptyState
          icon="calendar"
          title={CARE_COPY.homeNoAppointmentTitle}
          body={CARE_COPY.homeNoAppointmentBody}
          actionLabel={CARE_COPY.homeBookAction}
          onAction={() => navigate('booking-flow')}
        />
      )}

      <div className="mt-home-stats">
        <MtCard>
          <span className="mt-eyebrow">{CARE_COPY.homeReportsWaiting}</span>
          <strong className="mt-row-title" style={{ fontSize: '1.5rem' }}>
            {careNumber.format(counts.documentsReadyForReview || 0)}
          </strong>
          <button type="button" className="quiet" onClick={() => navigate('documents')}>
            {CARE_COPY.homeOpenDocuments}
          </button>
        </MtCard>
        <MtCard>
          <span className="mt-eyebrow">{CARE_COPY.homeUnreadNotifications}</span>
          <strong className="mt-row-title" style={{ fontSize: '1.5rem' }}>
            {careNumber.format(counts.unreadNotifications || 0)}
          </strong>
        </MtCard>
        <MtCard>
          <span className="mt-eyebrow">{CARE_COPY.homeUpcomingCount}</span>
          <strong className="mt-row-title" style={{ fontSize: '1.5rem' }}>
            {careNumber.format(counts.upcomingAppointments || 0)}
          </strong>
          <button type="button" className="quiet" onClick={() => navigate('appointments')}>
            {CARE_COPY.bookingViewAppointments}
          </button>
        </MtCard>
      </div>

      <MtSectionHead
        label={CARE_COPY.homeProvidersSection}
        onViewAll={() => navigate('providers')}
      />
      {providers.length > 0 && (
        <p className="mt-eyebrow" style={{ margin: '-8px 0 8px' }}>
          {`معاينة لأول ${careNumber.format(providers.length)} مرافق — اضغط «عرض الكل» لتصفح جميع المرافق`}
        </p>
      )}
      {providers.length ? (
        <div className="mt-directory-grid">
          {providers.map((p) => (
            <MtFacilityCard key={p.id} facility={p} onSelect={() => onOpenProvider(p.id)} />
          ))}
        </div>
      ) : (
        <MtEmptyState
          icon="hospital"
          title={CARE_COPY.providersEmptyTitle}
          body={CARE_COPY.providersEmptyBody}
        />
      )}

      <MtSectionHead
        label={CARE_COPY.homeSpecialtiesSection}
        onViewAll={() => navigate('specialties')}
      />
      {specialties.length ? (
        <div className="mt-grid">
          {specialties.map((s) => (
            <MtListRow
              key={s.id}
              title={s.nameAr}
              subtitle={CARE_COPY.specialtiesDoctorCount(careNumber.format(s.doctorCount || 0))}
              onClick={() => onOpenSpecialty(s.id)}
            />
          ))}
        </div>
      ) : (
        <MtEmptyState
          icon="hospital"
          title={CARE_COPY.specialtiesEmptyTitle}
          body={CARE_COPY.specialtiesEmptyBody}
          actionLabel={CARE_COPY.navSpecialties}
          onAction={() => navigate('specialties')}
        />
      )}
    </div>
  );
}

// 7.2 Providers Directory
export function ProvidersPage({ api, onOpenProvider }) {
  const care = useMemo(() => createCareApi(api), [api]);
  const [items, setItems] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [q, setQ] = useState('');
  const [area, setArea] = useState('');
  const [type, setType] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = (cursor) => {
    if (cursor) {
      setLoadingMore(true);
    } else {
      setLoading(true);
      setError(null);
    }
    care.providers({ q, area, type, limit: 20, ...(cursor ? { cursor } : {}) })
      .then((res) => {
        const pageItems = Array.isArray(res?.items) ? res.items : (Array.isArray(res) ? res : []);
        setItems((prev) => (cursor ? [...prev, ...pageItems] : pageItems));
        setNextCursor(res?.nextCursor || null);
      })
      .catch((err) => setError(careErrorMessage(err)))
      .finally(() => { setLoading(false); setLoadingMore(false); });
  };

  useEffect(() => { load(); }, [api, area, type]);

  const areas = useMemo(() => [...new Set(items.map((p) => p.area).filter(Boolean))], [items]);

  return (
    <div className="mt-page">
      <MtScreenTitle title={CARE_COPY.navProviders} subtitle={CARE_COPY.providersSubtitle} />

      <form
        className="mt-card mt-filters"
        onSubmit={(e) => { e.preventDefault(); load(); }}
      >
        <MtFormField id="mt-provider-q" label={CARE_COPY.search}>
          <input
            id="mt-provider-q"
            className="mt-field-input"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={CARE_COPY.providersSearchPlaceholder}
          />
        </MtFormField>
        <MtFormField id="mt-provider-area" label={CARE_COPY.providersAreaLabel}>
          <select
            id="mt-provider-area"
            className="mt-field-input"
            value={area}
            onChange={(e) => setArea(e.target.value)}
          >
            <option value="">{CARE_COPY.providersAreaAll}</option>
            {areas.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </MtFormField>
        <MtFormField id="mt-provider-type" label={CARE_COPY.providersTypeLabel}>
          <select
            id="mt-provider-type"
            className="mt-field-input"
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            <option value="">{CARE_COPY.providersTypeAll}</option>
            {Object.entries(CARE_COPY.providerTypes).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </MtFormField>
        <MtButton type="submit">{CARE_COPY.search}</MtButton>
      </form>

      {loading ? <MtLoadingState /> : error ? <MtErrorState message={error} onRetry={load} /> : !items.length ? (
        <MtEmptyState
          icon="hospital"
          title={CARE_COPY.providersEmptyTitle}
          body={CARE_COPY.providersEmptyBody}
          actionLabel={(q || area || type) ? CARE_COPY.clearFilters : undefined}
          onAction={() => { setQ(''); setArea(''); setType(''); }}
        />
      ) : (
        <>
          <div className="mt-directory-grid">
            {items.map((p) => (
              <MtFacilityCard key={p.id} facility={p} onSelect={() => onOpenProvider(p.id)} />
            ))}
          </div>
          {nextCursor && (
            <div style={{ display: 'flex', justifyContent: 'center', marginTop: 12 }}>
              <MtButton variant="secondary" disabled={loadingMore} onClick={() => load(nextCursor)}>
                {loadingMore ? CARE_COPY.loading : 'عرض المزيد'}
              </MtButton>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// 7.3 Provider Detail
export function ProviderDetailPage({ api, providerId, onBack, onOpenDoctor, onSeeDoctors }) {
  const care = useMemo(() => createCareApi(api), [api]);
  const [data, setData] = useState(null);
  const [selectedSpecId, setSelectedSpecId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = () => {
    setLoading(true);
    setError(null);
    care.providerDetail(providerId)
      .then((res) => setData(res))
      .catch((err) => setError(careErrorMessage(err)))
      .finally(() => setLoading(false));
  };

  useEffect(() => { if (providerId) load(); }, [api, providerId]);

  if (loading) return <MtLoadingState />;
  if (error) return <MtErrorState message={error} onRetry={load} />;
  const p = data?.provider;
  if (!p) return <MtEmptyState icon="hospital" title={CARE_COPY.providersEmptyTitle} />;

  return (
    <div className="mt-page">
      <MtAppBar title={p.name} onBack={onBack} />
      <MtCard>
        <div className="mt-actions-wrap" style={{ alignItems: 'center' }}>
          <MtAvatar src={p.photoPath ? `/v1/me/providers/${p.id}/photo` : null} name={p.name} large />
          <div className="mt-list-row-body">
            <span className="mt-row-title">{p.name}</span>
            <span className="mt-row-subtitle">
              {[CARE_COPY.providerTypes[p.type] || p.type, p.area, p.city].filter(Boolean).join(' · ')}
            </span>
            {p.addressLine && <span className="mt-row-subtitle">{CARE_COPY.providerAddressLabel}: {p.addressLine}</span>}
            {p.phone && <span className="mt-row-subtitle">{CARE_COPY.providerPhoneLabel}: <bdi dir="ltr">{p.phone}</bdi></span>}
          </div>
          {p.open24Hours && <MtStatusChip status="OPEN24" label={CARE_COPY.providerOpen24} />}
        </div>
        <div className="mt-actions-wrap">
          <MtButton variant="primary" onClick={() => onSeeDoctors(p.id)}>
            {CARE_COPY.providerSeeDoctors}
          </MtButton>
          {p.emergencyPhone && (
            <a className="mt-btn mt-btn-danger" href={`tel:${p.emergencyPhone}`}>
              <MtIcon name="phone" />
              <span>{CARE_COPY.providerEmergencyCall}: <bdi dir="ltr">{p.emergencyPhone}</bdi></span>
            </a>
          )}
        </div>
      </MtCard>

      <MtSectionHead label={CARE_COPY.providerSpecialtiesLabel} />
      {data.specialties?.length ? (
        <div className="mt-chip-row" role="group" aria-label={CARE_COPY.providerSpecialtiesLabel}>
          <MtChip selected={selectedSpecId === ''} onClick={() => setSelectedSpecId('')}>
            {CARE_COPY.dependentAll}
          </MtChip>
          {data.specialties.map((s) => (
            <MtChip
              key={s.id}
              selected={selectedSpecId === s.id}
              onClick={() => setSelectedSpecId((cur) => (cur === s.id ? '' : s.id))}
            >
              {`${s.nameAr} (${careNumber.format(s.doctorCount || 0)})`}
            </MtChip>
          ))}
        </div>
      ) : (
        <MtEmptyState icon="hospital" title={CARE_COPY.specialtiesEmptyTitle} />
      )}

      <MtSectionHead label={CARE_COPY.providerDoctorsLabel} />
      {(() => {
        const filteredDoctors = selectedSpecId
          ? (data.doctors || []).filter((d) => d.specialtyId === selectedSpecId)
          : (data.doctors || []);
        return filteredDoctors.length ? (
        <div className="mt-directory-grid">
          {filteredDoctors.map((d) => (
            <button
              type="button"
              key={d.doctorUserId}
              className="mt-directory-card"
              onClick={() => onOpenDoctor(d.doctorUserId, d.providerId || providerId, d.specialtyId)}
            >
              <MtAvatar src={d.photoPath ? `/v1/me/doctors/${d.doctorUserId}/photo` : null} name={d.name} square />
              <div className="mt-directory-card-body">
                <span className="mt-directory-card-title">{[d.title, d.name].filter(Boolean).join(' ')}</span>
                {d.specialtyNameAr && <span className="mt-directory-card-sub">{d.specialtyNameAr}</span>}
                <div className="mt-directory-card-meta">
                  {d.nextAvailableAt ? (
                    <span>{CARE_COPY.doctorsNextAvailable}: <bdi dir="ltr">{formatCareDateTime(d.nextAvailableAt)}</bdi></span>
                  ) : (
                    <span style={{ color: 'var(--mt-ink-muted)', fontWeight: 500 }}>{CARE_COPY.doctorsNoSlotYet}</span>
                  )}
                </div>
              </div>
              <MtIcon name="chevron" />
            </button>
          ))}
        </div>
      ) : (
        <MtEmptyState icon="hospital" title={CARE_COPY.doctorsEmptyTitle} body={CARE_COPY.doctorsEmptyBody} />
      );
      })()}
    </div>
  );
}

// 7.4 Specialties Grid
export function SpecialtiesPage({ api, onOpenSpecialty, onBrowseProviders }) {
  const care = useMemo(() => createCareApi(api), [api]);
  const [items, setItems] = useState([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = () => {
    setLoading(true);
    setError(null);
    care.specialties()
      .then((res) => setItems(res?.items || []))
      .catch((err) => setError(careErrorMessage(err)))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, [api]);

  const filtered = useMemo(() => {
    const deduped = dedupeSpecialties(items);
    const needle = q.trim().toLowerCase();
    if (!needle) return deduped;
    return deduped.filter((s) =>
      (s.nameAr || '').toLowerCase().includes(needle) || (s.nameEn || '').toLowerCase().includes(needle),
    );
  }, [items, q]);

  return (
    <div className="mt-page">
      <MtScreenTitle title={CARE_COPY.navSpecialties} subtitle={CARE_COPY.specialtiesSubtitle} />
      <MtCard>
        <MtFormField id="mt-spec-q" label={CARE_COPY.search}>
          <input
            id="mt-spec-q"
            className="mt-field-input"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={CARE_COPY.specialtiesSearchPlaceholder}
          />
        </MtFormField>
      </MtCard>

      {loading ? <MtLoadingState /> : error ? <MtErrorState message={error} onRetry={load} /> : !filtered.length ? (
        <MtEmptyState
          icon="hospital"
          title={CARE_COPY.specialtiesEmptyTitle}
          body={CARE_COPY.specialtiesEmptyBody}
          actionLabel={q ? CARE_COPY.clearFilters : CARE_COPY.navProviders}
          onAction={() => (q ? setQ('') : onBrowseProviders?.())}
        />
      ) : (
        <div className="mt-grid">
          {filtered.map((s) => (
            <MtListRow
              key={s.id}
              title={s.nameAr}
              subtitle={CARE_COPY.specialtiesDoctorCount(careNumber.format(s.doctorCount || 0))}
              onClick={() => onOpenSpecialty(s.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// 7.5 Doctors List
export function DoctorsPage({ api, specialtyId, providerId, onClearFilter, onOpenDoctor }) {
  const care = useMemo(() => createCareApi(api), [api]);
  const [items, setItems] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = (overrideQ, cursor) => {
    const query = overrideQ !== undefined ? overrideQ : q;
    if (cursor) {
      setLoadingMore(true);
    } else {
      setLoading(true);
      setError(null);
    }
    care.doctors({ specialtyId, providerId, q: query, limit: 20, ...(cursor ? { cursor } : {}) })
      .then((res) => {
        const pageItems = Array.isArray(res?.items) ? res.items : (Array.isArray(res) ? res : []);
        setItems((prev) => (cursor ? [...prev, ...pageItems] : pageItems));
        setNextCursor(res?.nextCursor || null);
      })
      .catch((err) => setError(careErrorMessage(err)))
      .finally(() => { setLoading(false); setLoadingMore(false); });
  };

  useEffect(() => { load(); }, [api, specialtyId, providerId]);

  const clearAllFilters = () => {
    setQ('');
    if (specialtyId || providerId) {
      onClearFilter?.();
    } else {
      load('');
    }
  };

  return (
    <div className="mt-page">
      <MtScreenTitle
        title={CARE_COPY.navDoctors}
        subtitle={CARE_COPY.doctorsSubtitle}
        action={(q || specialtyId || providerId) ? (
          <MtButton variant="ghost" onClick={clearAllFilters}>{CARE_COPY.clearFilters}</MtButton>
        ) : undefined}
      />

      <form className="mt-card mt-filters" onSubmit={(e) => { e.preventDefault(); load(); }}>
        <MtFormField id="mt-doc-q" label={CARE_COPY.search}>
          <input
            id="mt-doc-q"
            className="mt-field-input"
            type="search"
            value={q}
            onChange={(e) => {
              const nextVal = e.target.value;
              setQ(nextVal);
              if (nextVal === '') load('');
            }}
            placeholder={CARE_COPY.doctorsSearchPlaceholder}
          />
        </MtFormField>
        <MtButton type="submit">{CARE_COPY.search}</MtButton>
      </form>

      {loading ? <MtLoadingState /> : error ? <MtErrorState message={error} onRetry={() => load()} /> : !items.length ? (
        <MtEmptyState
          icon="hospital"
          title={CARE_COPY.doctorsEmptyTitle}
          body={CARE_COPY.doctorsEmptyBody}
          actionLabel={(q || specialtyId || providerId) ? CARE_COPY.clearFilters : undefined}
          onAction={clearAllFilters}
        />
      ) : (
        <>
          <div className="mt-directory-grid">
            {items.map((d) => (
              <button
                type="button"
                key={d.doctorUserId}
                className="mt-directory-card"
                onClick={() => onOpenDoctor(d.doctorUserId, d.providerId || providerId, d.specialtyId)}
              >
                <MtAvatar src={d.photoPath ? `/v1/me/doctors/${d.doctorUserId}/photo` : null} name={d.name} square />
                <div className="mt-directory-card-body">
                  <span className="mt-directory-card-title">{[d.title, d.name].filter(Boolean).join(' ')}</span>
                  <span className="mt-directory-card-sub">
                    {[d.specialtyNameAr, d.providerName].filter(Boolean).join(' · ')}
                  </span>
                  <div className="mt-directory-card-meta">
                    {d.nextAvailableAt ? (
                      <span>{CARE_COPY.doctorsNextAvailable}: <bdi dir="ltr">{formatCareDateTime(d.nextAvailableAt)}</bdi></span>
                    ) : (
                      <span style={{ color: 'var(--mt-ink-muted)', fontWeight: 500 }}>{CARE_COPY.doctorsNoSlotYet}</span>
                    )}
                  </div>
                </div>
                <MtIcon name="chevron" />
              </button>
            ))}
          </div>
          {nextCursor && (
            <div style={{ display: 'flex', justifyContent: 'center', marginTop: 12 }}>
              <MtButton variant="secondary" disabled={loadingMore} onClick={() => load(undefined, nextCursor)}>
                {loadingMore ? CARE_COPY.loading : 'عرض المزيد'}
              </MtButton>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// 7.6 Doctor Profile
export function DoctorProfilePage({ api, doctorUserId, providerId, specialtyId, onBack, onBook }) {
  const care = useMemo(() => createCareApi(api), [api]);
  const [doctor, setDoctor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = () => {
    setLoading(true);
    setError(null);
    care.doctorDetail(doctorUserId, providerId, specialtyId)
      .then((res) => setDoctor(res?.doctor || null))
      .catch((err) => setError(careErrorMessage(err)))
      .finally(() => setLoading(false));
  };

  useEffect(() => { if (doctorUserId) load(); }, [api, doctorUserId, providerId, specialtyId]);

  if (loading) return <MtLoadingState />;
  if (error) return <MtErrorState message={error} onRetry={load} />;
  if (!doctor) return <MtEmptyState icon="hospital" title={CARE_COPY.doctorsEmptyTitle} />;

  return (
    <div className="mt-page">
      <MtAppBar title={doctor.name} onBack={onBack} />
      <MtCard>
        <div className="mt-actions-wrap" style={{ alignItems: 'center' }}>
          <MtAvatar src={doctor.photoPath ? `/v1/me/doctors/${doctor.doctorUserId}/photo` : null} name={doctor.name} large />
          <div className="mt-list-row-body">
            <span className="mt-row-title">{[doctor.title, doctor.name].filter(Boolean).join(' ')}</span>
            <span className="mt-row-subtitle">{[doctor.specialtyNameAr, doctor.providerName].filter(Boolean).join(' · ')}</span>
            <span className="mt-row-subtitle">
              {doctor.nextAvailableAt ? (
                <>{CARE_COPY.doctorsNextAvailable}: <bdi dir="ltr">{formatCareDateTime(doctor.nextAvailableAt)}</bdi></>
              ) : CARE_COPY.doctorsNoSlotYet}
            </span>
          </div>
        </div>

        {!doctor.specialtyId ? (
          <div className="mt-notice-warning" role="status">{CARE_COPY.doctorNoSpecialtyCannotBook}</div>
        ) : doctor.canBook === false ? (
          <div className="mt-notice-warning" role="status">{CARE_COPY.doctorNoSlotsAtFacility}</div>
        ) : null}
        <div className="mt-doctor-book-cta">
          <MtButton
            variant="raised"
            disabled={!(doctor.specialtyId || specialtyId) || doctor.canBook === false}
            onClick={() => onBook({
              ...doctor,
              providerId: doctor.providerId || providerId || doctor.providers?.[0]?.id || '',
              specialtyId: doctor.specialtyId || specialtyId || '',
            })}
          >
            {CARE_COPY.doctorsBookButton}
          </MtButton>
        </div>

        {doctor.bioAr && (
          <div>
            <div className="mt-eyebrow">{CARE_COPY.doctorsBioLabel}</div>
            <p className="mt-row-subtitle" style={{ margin: '4px 0 0' }}>{doctor.bioAr}</p>
          </div>
        )}
        {doctor.languages?.length > 0 && (
          <div>
            <div className="mt-eyebrow">{CARE_COPY.doctorsLanguagesLabel}</div>
            <div className="mt-chip-row">
              {doctor.languages.map((lang) => <MtStatusChip key={lang} status="neutral" label={lang} />)}
            </div>
          </div>
        )}
        {doctor.providers?.length > 0 && (
          <div>
            <div className="mt-eyebrow">{CARE_COPY.doctorsProvidersLabel}</div>
            <div className="mt-chip-row">
              {doctor.providers.map((p) => <MtStatusChip key={p.id} status="neutral" label={p.name} />)}
            </div>
          </div>
        )}
      </MtCard>
    </div>
  );
}

function MtActionsRow({ children }) {
  return <div className="mt-actions-wrap">{children}</div>;
}

// 7.8 Appointments (upcoming, past, cancelled + cancel/reschedule)
export function AppointmentsPage({ api, dependents = [], selectedDependent, onSelectDependent, navigate }) {
  const care = useMemo(() => createCareApi(api), [api]);
  const [status, setStatus] = useState('upcoming');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [actionSuccess, setActionSuccess] = useState(null);
  const retryActionRef = useRef(null);
  const [cancelling, setCancelling] = useState(null);
  const [cancelReason, setCancelReason] = useState('');
  const [rescheduling, setRescheduling] = useState(null);
  const [rescheduleLoading, setRescheduleLoading] = useState(false);
  const [availDays, setAvailDays] = useState([]);
  const [newDate, setNewDate] = useState('');
  const [newSlot, setNewSlot] = useState(null);
  const [busy, setBusy] = useState(false);

  const isSelfOnly = selectedDependent === 'self';
  const dependentId = selectedDependent && !isSelfOnly ? selectedDependent : '';

  const load = () => {
    setLoading(true);
    setError(null);
    fetchAllPages((p) => care.appointments({ status, dependentId, ...p }))
      .then((list) => {
        setItems(isSelfOnly ? list.filter((a) => !a.dependentId) : list);
      })
      .catch((err) => setError(careErrorMessage(err)))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, [api, status, dependentId, isSelfOnly]);

  const startReschedule = (appt) => {
    setRescheduling(appt);
    setCancelling(null);
    setAvailDays([]);
    setNewDate('');
    setNewSlot(null);
    setActionError(null);
    setActionSuccess(null);
    setRescheduleLoading(true);
    retryActionRef.current = null;
    const { from, to } = defaultRange();
    care.doctorAvailability(appt.doctorUserId, from, to, appt.providerId)
      .then((res) => {
        const list = res?.days || [];
        setAvailDays(list);
        if (list.length) {
          setNewDate(resolveRescheduleDay(appt, list));
        }
      })
      .catch((err) => {
        retryActionRef.current = () => startReschedule(appt);
        setActionError(careErrorMessage(err));
      })
      .finally(() => setRescheduleLoading(false));
  };

  const confirmCancel = async (e) => {
    e?.preventDefault();
    if (!cancelling) return;
    setBusy(true);
    setActionError(null);
    setActionSuccess(null);
    retryActionRef.current = null;
    try {
      await care.cancelAppointment(cancelling.id, cancelReason.trim() || null);
      setCancelling(null);
      setCancelReason('');
      setActionSuccess('تم إلغاء الموعد بنجاح.');
      load();
    } catch (err) {
      retryActionRef.current = () => confirmCancel();
      setActionError(careErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const confirmReschedule = async () => {
    if (!rescheduling || !newSlot) return;
    setBusy(true);
    setActionError(null);
    setActionSuccess(null);
    retryActionRef.current = null;
    try {
      await care.rescheduleAppointment(rescheduling.id, newSlot.slotId);
      setRescheduling(null);
      setNewSlot(null);
      setActionSuccess('تم إعادة جدولة الموعد بنجاح.');
      load();
    } catch (err) {
      retryActionRef.current = () => confirmReschedule();
      setActionError(careErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const emptyMeta = status === 'upcoming'
    ? { title: CARE_COPY.appointmentsEmptyUpcomingTitle, body: CARE_COPY.appointmentsEmptyUpcomingBody, action: CARE_COPY.homeBookAction }
    : status === 'past'
      ? { title: CARE_COPY.appointmentsEmptyPastTitle, body: CARE_COPY.appointmentsEmptyPastBody, action: CARE_COPY.homeBookAction }
      : { title: CARE_COPY.appointmentsEmptyCancelledTitle, body: CARE_COPY.appointmentsEmptyCancelledBody, action: CARE_COPY.homeBookAction };

  return (
    <div className="mt-page">
      <MtScreenTitle
        title={CARE_COPY.navAppointments}
        subtitle={CARE_COPY.appointmentsSubtitle}
        action={<MtButton variant="raised" onClick={() => navigate('doctors', { clearDirectoryFilters: true })}>{CARE_COPY.homeBookAction}</MtButton>}
      />

      <div className="mt-chip-row" role="tablist" aria-label={CARE_COPY.navAppointments}>
        <MtChip selected={status === 'upcoming'} onClick={() => setStatus('upcoming')}>{CARE_COPY.appointmentsTabUpcoming}</MtChip>
        <MtChip selected={status === 'past'} onClick={() => setStatus('past')}>{CARE_COPY.appointmentsTabPast}</MtChip>
        <MtChip selected={status === 'cancelled'} onClick={() => setStatus('cancelled')}>{CARE_COPY.appointmentsTabCancelled}</MtChip>
      </div>

      <MtDependentSwitcher
        dependents={dependents}
        value={selectedDependent}
        onChange={onSelectDependent}
        includeAll
        onManage={() => navigate('dependents')}
      />

      {actionSuccess && (
        <div
          role="status"
          style={{
            padding: '12px 16px',
            borderRadius: '10px',
            background: 'var(--mt-success-surface, #e8f5ef)',
            color: 'var(--mt-success, #0f5132)',
            fontWeight: 600,
            marginBottom: '12px',
          }}
        >
          {actionSuccess}
        </div>
      )}

      {actionError && (
        <MtErrorState
          message={actionError}
          onRetry={retryActionRef.current ? () => retryActionRef.current?.() : undefined}
        />
      )}

      {cancelling && (
        <form className="mt-card" onSubmit={confirmCancel}>
          <MtSectionHead label={CARE_COPY.appointmentCancelTitle} />
          <p className="mt-row-subtitle">{cancelling.doctorName} · <bdi dir="ltr">{formatCareDateTime(cancelling.scheduledFor)}</bdi></p>
          <MtFormField id="mt-cancel-reason" label={CARE_COPY.appointmentCancelReasonLabel}>
            <input
              id="mt-cancel-reason"
              className="mt-field-input"
              maxLength={280}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
            />
          </MtFormField>
          <MtActionsRow>
            <MtButton type="submit" variant="danger" disabled={busy}>{CARE_COPY.appointmentCancelConfirm}</MtButton>
            <MtButton variant="ghost" onClick={() => setCancelling(null)}>{CARE_COPY.cancel}</MtButton>
          </MtActionsRow>
        </form>
      )}

      {rescheduling && (
        <MtCard>
          <MtSectionHead label={CARE_COPY.appointmentRescheduleTitle} />
          {rescheduleLoading ? (
            <MtLoadingState />
          ) : (
            <MtSlotPicker
              days={availDays}
              selectedDate={newDate}
              onSelectDate={(d) => { setNewDate(d); setNewSlot(null); }}
              selectedSlotId={newSlot?.slotId}
              onSelectSlot={setNewSlot}
            />
          )}
          <MtActionsRow>
            <MtButton variant="primary" disabled={busy || rescheduleLoading || !newSlot} onClick={confirmReschedule}>
              {CARE_COPY.appointmentRescheduleConfirm}
            </MtButton>
            <MtButton variant="ghost" onClick={() => { setRescheduling(null); setAvailDays([]); setNewSlot(null); }}>{CARE_COPY.cancel}</MtButton>
          </MtActionsRow>
        </MtCard>
      )}

      {loading ? <MtLoadingState /> : error ? <MtErrorState message={error} onRetry={load} /> : !items.length ? (
        <MtEmptyState
          icon="calendar"
          title={emptyMeta.title}
          body={emptyMeta.body}
          actionLabel={emptyMeta.action}
          onAction={emptyMeta.action ? () => navigate('booking-flow') : undefined}
        />
      ) : (
        <div className="mt-list">
          {items.map((appt) => (
            <MtAppointmentCard
              key={appt.id}
              appointment={appt}
              onCancel={(a) => { setCancelling(a); setRescheduling(null); setActionError(null); }}
              onReschedule={startReschedule}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// Contract Addendum 3: Hierarchical Booking Flow
// Step 1: Facility (GET /v1/me/providers)
// Step 2: Specialty at facility (GET /v1/me/providers/:providerId/specialties)
// Step 3: Doctor at facility & specialty (GET /v1/me/providers/:providerId/specialties/:specialtyId/doctors)
// Step 4: Doctor card (GET /v1/me/doctors/:doctorUserId + availability check scoped to providerId; pinned Book button, NO slot list on card)
// Step 5: Slot picker & booking confirmation (POST /v1/me/appointments with providerId, doctorUserId, specialtyId, slotStart)
export function BookingFlowPage({ api, dependents = [], activated = true, initialDoctor = null, initialDraft = null, onSeedConsumed, onDraftConsumed, onManageDependents, onViewAppointments }) {
  const care = useMemo(() => createCareApi(api), [api]);
  const [step, setStep] = useState(initialDraft?.step || 'facility');
  const [facility, setFacility] = useState(initialDraft?.facility || null);
  const [specialty, setSpecialty] = useState(initialDraft?.specialty || null);
  const [doctorSummary, setDoctorSummary] = useState(initialDraft?.doctorSummary || null);
  const [doctorDetail, setDoctorDetail] = useState(initialDraft?.doctorDetail || null);
  const [facilities, setFacilities] = useState(initialDraft?.facilities || []);
  const [specialties, setSpecialties] = useState(initialDraft?.specialties || []);
  const [doctors, setDoctors] = useState(initialDraft?.doctors || []);
  const [hasSlots, setHasSlots] = useState(initialDraft?.hasSlots || false);
  const [days, setDays] = useState(initialDraft?.days || []);
  const [selectedDate, setSelectedDate] = useState(initialDraft?.selectedDate || '');
  const [selectedSlot, setSelectedSlot] = useState(initialDraft?.selectedSlot || null);
  const [dependentId, setDependentId] = useState(initialDraft?.dependentId || 'self');
  const [reason, setReason] = useState(initialDraft?.reason || '');
  const [loading, setLoading] = useState(!initialDraft);
  const [error, setError] = useState(null);
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmed, setConfirmed] = useState(null);
  const reqSeqRef = useRef(0);
  const attemptKeyRef = useRef(null);

  const loadFacilities = () => {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError(null);
    fetchAllPages((p) => care.providers(p))
      .then((list) => { if (seq === reqSeqRef.current) setFacilities(list); })
      .catch((err) => { if (seq === reqSeqRef.current) setError(careErrorMessage(err)); })
      .finally(() => { if (seq === reqSeqRef.current) setLoading(false); });
  };

  const seedHandledRef = useRef(false);

  useEffect(() => {
    if (seedHandledRef.current) return;
    if (initialDraft) {
      seedHandledRef.current = true;
      onDraftConsumed?.();
      return;
    }
    if (initialDoctor?.doctorUserId && initialDoctor?.providerId) {
      seedHandledRef.current = true;
      onSeedConsumed?.();
      const seededFac = { id: initialDoctor.providerId, name: initialDoctor.providerName || '' };
      const hasSpec = Boolean(initialDoctor.specialtyId);
      const seededSpec = hasSpec
        ? {
            id: initialDoctor.specialtyId,
            nameAr: initialDoctor.specialtyNameAr || '',
            nameEn: initialDoctor.specialtyNameEn || '',
          }
        : null;
      setFacility(seededFac);
      setSpecialty(seededSpec);
      setDoctorSummary(initialDoctor);
      setStep(hasSpec ? 'slots' : 'card');
      const seq = ++reqSeqRef.current;
      const { from, to } = defaultRange();
      setLoading(true);
      setError(null);
      // Load parent lists in parallel so back/breadcrumb navigation never dead-ends on false empty states.
      Promise.all([
        care.doctorDetail(initialDoctor.doctorUserId, seededFac.id, seededSpec?.id),
        care.doctorAvailability(initialDoctor.doctorUserId, from, to, seededFac.id, seededSpec?.id),
        fetchAllPages((p) => care.providers(p)),
        care.providerSpecialties(seededFac.id).then((res) => (Array.isArray(res?.items) ? res.items : (Array.isArray(res) ? res : []))),
        hasSpec
          ? fetchAllPages((p) => care.providerSpecialtyDoctors(seededFac.id, seededSpec.id, p))
          : Promise.resolve([]),
      ])
        .then(([detailRes, availRes, facList, specList, docList]) => {
          if (seq !== reqSeqRef.current) return;
          setDoctorDetail(detailRes?.doctor || detailRes || initialDoctor);
          const list = availRes?.days || [];
          setDays(list);
          if (list.length) setSelectedDate(list[0].date);
          setHasSlots(list.some((d) => Array.isArray(d.slots) && d.slots.length > 0));
          setFacilities(facList);
          setSpecialties(specList);
          setDoctors(docList);
        })
        .catch((err) => { if (seq === reqSeqRef.current) setError(careErrorMessage(err)); })
        .finally(() => { if (seq === reqSeqRef.current) setLoading(false); });
      return;
    }
    seedHandledRef.current = true;
    loadFacilities();
  }, [api]);

  const pickFacility = (p) => {
    const seq = ++reqSeqRef.current;
    attemptKeyRef.current = null;
    setFacility(p);
    setSpecialty(null);
    setDoctorSummary(null);
    setDoctorDetail(null);
    setSelectedSlot(null);
    setStep('specialty');
    setLoading(true);
    setError(null);
    care.providerSpecialties(p.id)
      .then((res) => { if (seq === reqSeqRef.current) setSpecialties(Array.isArray(res?.items) ? res.items : (Array.isArray(res) ? res : [])); })
      .catch((err) => { if (seq === reqSeqRef.current) setError(careErrorMessage(err)); })
      .finally(() => { if (seq === reqSeqRef.current) setLoading(false); });
  };

  const pickSpecialty = (sp) => {
    const seq = ++reqSeqRef.current;
    attemptKeyRef.current = null;
    setSpecialty(sp);
    setDoctorSummary(null);
    setDoctorDetail(null);
    setSelectedSlot(null);
    setStep('doctor');
    setLoading(true);
    setError(null);
    fetchAllPages((p) => care.providerSpecialtyDoctors(facility.id, sp.id, p))
      .then((list) => { if (seq === reqSeqRef.current) setDoctors(list); })
      .catch((err) => { if (seq === reqSeqRef.current) setError(careErrorMessage(err)); })
      .finally(() => { if (seq === reqSeqRef.current) setLoading(false); });
  };

  const pickDoctor = (doc) => {
    const seq = ++reqSeqRef.current;
    attemptKeyRef.current = null;
    const facId = facility.id;
    const specId = specialty.id;
    setDoctorSummary(doc);
    setDoctorDetail(null);
    setHasSlots(false);
    setDays([]);
    setSelectedDate('');
    setSelectedSlot(null);
    setFormError(null);
    setStep('card');
    setLoading(true);
    setError(null);
    const { from, to } = defaultRange();
    Promise.all([
      care.doctorDetail(doc.doctorUserId, facId, specId),
      care.doctorAvailability(doc.doctorUserId, from, to, facId, specId),
    ])
      .then(([detailRes, availRes]) => {
        if (seq !== reqSeqRef.current) return;
        setDoctorDetail(detailRes?.doctor || detailRes || doc);
        const list = availRes?.days || [];
        setDays(list);
        if (list.length) setSelectedDate(list[0].date);
        setHasSlots(list.some((d) => Array.isArray(d.slots) && d.slots.length > 0));
      })
      .catch((err) => { if (seq === reqSeqRef.current) setError(careErrorMessage(err)); })
      .finally(() => { if (seq === reqSeqRef.current) setLoading(false); });
  };

  const retrySlots = () => {
    if (!doctorSummary || !facility?.id || !specialty?.id) return;
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError(null);
    const { from, to } = defaultRange();
    Promise.all([
      care.doctorDetail(doctorSummary.doctorUserId, facility.id, specialty.id),
      care.doctorAvailability(doctorSummary.doctorUserId, from, to, facility.id, specialty.id),
    ])
      .then(([detailRes, availRes]) => {
        if (seq !== reqSeqRef.current) return;
        setDoctorDetail(detailRes?.doctor || detailRes || doctorSummary);
        const list = availRes?.days || [];
        setDays(list);
        if (list.length) setSelectedDate(list[0].date);
        setHasSlots(list.some((d) => Array.isArray(d.slots) && d.slots.length > 0));
      })
      .catch((err) => { if (seq === reqSeqRef.current) setError(careErrorMessage(err)); })
      .finally(() => { if (seq === reqSeqRef.current) setLoading(false); });
  };

  const submitBooking = async (e) => {
    e.preventDefault();
    setFormError(null);
    if (!activated) {
      setFormError(CARE_COPY.pendingActivationNotice);
      return;
    }
    if (!selectedSlot) {
      setFormError(CARE_COPY.bookingSelectSlotFirst);
      return;
    }
    if (selectedSlot.providerId && selectedSlot.providerId !== facility.id) {
      setFormError(CARE_COPY.errors.SLOT_FACILITY_MISMATCH);
      return;
    }
    if (reason.trim().length > 280) {
      setFormError(CARE_COPY.bookingReasonTooLong);
      return;
    }
    const payload = {
      providerId: selectedSlot.providerId,
      doctorUserId: (doctorDetail || doctorSummary).doctorUserId,
      specialtyId: specialty.id,
      slotId: selectedSlot.slotId,
      dependentId: dependentId === 'self' ? null : dependentId,
      reason: reason.trim() || null,
    };
    const fingerprint = JSON.stringify(payload);
    if (!attemptKeyRef.current || attemptKeyRef.current.fingerprint !== fingerprint) {
      attemptKeyRef.current = { fingerprint, key: createIdempotencyKey() };
    }
    setSubmitting(true);
    try {
      const res = await care.createAppointment(payload, attemptKeyRef.current.key);
      attemptKeyRef.current = null;
      setConfirmed(res?.appointment || null);
      setStep('confirmed');
    } catch (err) {
      setFormError(careErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const openManageDependents = () => {
    onManageDependents?.({
      step,
      facility,
      specialty,
      doctorSummary,
      doctorDetail,
      facilities,
      specialties,
      doctors,
      hasSlots,
      days,
      selectedDate,
      selectedSlot,
      dependentId,
      reason,
    });
  };

  const breadcrumb = (
    <nav className="mt-breadcrumb" aria-label="مسار الحجز">
      <button
        type="button"
        onClick={() => {
          setSpecialty(null);
          setDoctorSummary(null);
          setStep('facility');
          if (!facilities.length) loadFacilities();
        }}
      >
        {facility ? facility.name : CARE_COPY.hierarchyStepFacility}
      </button>
      {specialty && (
        <>
          <span aria-hidden="true">›</span>
          <button
            type="button"
            onClick={() => {
              setDoctorSummary(null);
              if (!specialties.length && facility) pickFacility(facility);
              else setStep('specialty');
            }}
          >
            {specialty.nameAr || specialty.nameEn}
          </button>
        </>
      )}
      {doctorSummary && (step === 'card' || step === 'slots') && (
        <>
          <span aria-hidden="true">›</span>
          <button
            type="button"
            onClick={() => {
              if (!doctors.length && specialty && facility) pickSpecialty(specialty);
              else if (!specialty && facility) pickFacility(facility);
              else setStep('doctor');
            }}
          >
            {doctorSummary.name}
          </button>
        </>
      )}
    </nav>
  );

  if (step === 'confirmed' && confirmed) {
    return (
      <div className="mt-page">
        <MtScreenTitle title={CARE_COPY.bookingConfirmedTitle} subtitle={CARE_COPY.bookingConfirmedBody} />
        <MtAppointmentCard appointment={confirmed} />
        <MtActionsRow>
          <MtButton variant="primary" onClick={onViewAppointments}>{CARE_COPY.bookingViewAppointments}</MtButton>
        </MtActionsRow>
      </div>
    );
  }

  return (
    <div className="mt-page">
      {breadcrumb}

      {step === 'facility' && (
        <>
          <MtScreenTitle title={CARE_COPY.hierarchyStepFacility} />
          {loading ? <MtLoadingState /> : error ? <MtErrorState message={error} onRetry={loadFacilities} /> : !facilities.length ? (
            <MtEmptyState
              icon="hospital"
              title={CARE_COPY.hierarchyNoFacilitiesTitle}
              body={CARE_COPY.hierarchyNoFacilitiesBody}
            />
          ) : (
            <div className="mt-list">
              {facilities.map((p) => (
                <MtFacilityCard
                  key={p.id}
                  facility={p}
                  onSelect={() => pickFacility(p)}
                />
              ))}
            </div>
          )}
        </>
      )}

      {step === 'specialty' && facility && (
        <>
          <MtScreenTitle title={CARE_COPY.hierarchyStepSpecialty} subtitle={facility.name} />
          {loading ? <MtLoadingState /> : error ? <MtErrorState message={error} onRetry={() => pickFacility(facility)} /> : !specialties.length ? (
            <MtEmptyState
              icon="grid"
              title={CARE_COPY.hierarchyNoSpecialtiesTitle}
              body={CARE_COPY.hierarchyNoSpecialtiesBody}
            />
          ) : (
            <div className="mt-specialty-grid">
              {specialties.map((sp) => (
                <MtSpecialtyTile
                  key={sp.id}
                  specialty={sp}
                  onClick={() => pickSpecialty(sp)}
                />
              ))}
            </div>
          )}
        </>
      )}

      {step === 'doctor' && facility && specialty && (
        <>
          <MtScreenTitle
            title={CARE_COPY.hierarchyStepDoctor}
            subtitle={`${facility.name} · ${specialty.nameAr}`}
          />
          {loading ? <MtLoadingState /> : error ? <MtErrorState message={error} onRetry={() => pickSpecialty(specialty)} /> : !doctors.length ? (
            <MtEmptyState
              icon="doctor"
              title={CARE_COPY.hierarchyNoDoctorsTitle}
              body={CARE_COPY.hierarchyNoDoctorsBody}
            />
          ) : (
            <div className="mt-list">
              {doctors.map((doc) => (
                <MtListRow
                  key={doc.doctorUserId}
                  leading={
                    <MtAvatar
                      name={doc.name}
                      src={doc.photoUrl || (doc.photoPath ? `/v1/me/doctors/${encodeURIComponent(doc.doctorUserId)}/photo` : null)}
                    />
                  }
                  title={doc.name}
                  subtitle={[doc.title, doc.specialtyNameAr].filter(Boolean).join(' · ')}
                  onClick={() => pickDoctor(doc)}
                />
              ))}
            </div>
          )}
        </>
      )}

      {step === 'card' && facility && doctorSummary && (
        <>
          <MtAppBar
            title={doctorSummary.name}
            onBack={() => {
              if (specialty) setStep('doctor');
              else setStep('specialty');
            }}
          />
          {loading ? <MtLoadingState /> : error ? <MtErrorState message={error} onRetry={() => pickDoctor(doctorSummary)} /> : (() => {
            const doc = doctorDetail || doctorSummary;
            const effectiveSpecId = doc.specialtyId || specialty?.id || null;
            const photoSrc = doc.photoUrl || (doc.photoPath ? `/v1/me/doctors/${encodeURIComponent(doc.doctorUserId)}/photo` : null);
            return (
              <>
                <MtCard>
                  <div className="mt-doctor-header">
                    <MtAvatar name={doc.name} src={photoSrc} large />
                    <div className="mt-doctor-header-body">
                      <div className="mt-screen-title"><h1>{doc.name}</h1></div>
                      <div className="mt-row-subtitle">
                        {[doc.specialtyNameAr || specialty?.nameAr, doc.specialtyNameEn || specialty?.nameEn].filter(Boolean).join(' · ')}
                      </div>
                      <div className="mt-eyebrow">{CARE_COPY.doctorFacilityLabel}: {facility.name}</div>
                    </div>
                  </div>
                  {doc.qualifications && (
                    <div>
                      <div className="mt-eyebrow">{CARE_COPY.doctorQualificationsLabel}</div>
                      <div className="mt-row-subtitle">{Array.isArray(doc.qualifications) ? doc.qualifications.join(' · ') : doc.qualifications}</div>
                    </div>
                  )}
                  {doc.yearsOfExperience != null && (
                    <div>
                      <div className="mt-eyebrow">{CARE_COPY.doctorExperienceLabel}</div>
                      <div className="mt-row-subtitle">{CARE_COPY.doctorExperienceYears(doc.yearsOfExperience)}</div>
                    </div>
                  )}
                  {Array.isArray(doc.languages) && doc.languages.length > 0 && (
                    <div>
                      <div className="mt-eyebrow">{CARE_COPY.doctorsLanguagesLabel}</div>
                      <div className="mt-chip-row">
                        {doc.languages.map((lang) => <MtChip key={lang}>{lang}</MtChip>)}
                      </div>
                    </div>
                  )}
                  {doc.bioAr && (
                    <div>
                      <div className="mt-eyebrow">{CARE_COPY.doctorsBioLabel}</div>
                      <div className="mt-row-subtitle">{doc.bioAr}</div>
                    </div>
                  )}
                </MtCard>
                <div className="mt-card" style={{ marginBlockStart: 'var(--mt-space-3)' }}>
                  <MtDependentSwitcher
                    dependents={dependents}
                    value={dependentId}
                    onChange={setDependentId}
                    label={CARE_COPY.bookingForWhom}
                    onManage={onManageDependents ? openManageDependents : undefined}
                  />
                </div>
                <div className="mt-pinned-cta">
                  {!effectiveSpecId ? (
                    <div className="mt-notice-warning" role="status">{CARE_COPY.doctorNoSpecialtyCannotBook}</div>
                  ) : !hasSlots ? (
                    <div className="mt-notice-warning" role="status">{CARE_COPY.doctorNoSlotsAtFacility}</div>
                  ) : null}
                  <MtButton
                    variant="raised"
                    disabled={!effectiveSpecId || !hasSlots}
                    onClick={() => setStep('slots')}
                  >
                    {CARE_COPY.doctorsBookButton}
                  </MtButton>
                </div>
              </>
            );
          })()}
        </>
      )}

      {step === 'slots' && facility && specialty && doctorSummary && (
        <>
          <MtAppBar title={`${CARE_COPY.bookingTitle} · ${doctorSummary.name}`} onBack={() => setStep('card')} />
          {loading ? (
            <MtLoadingState />
          ) : error ? (
            <MtErrorState message={error} onRetry={retrySlots} />
          ) : (
            <>
              {!activated && <div className="mt-notice-warning" role="status">{CARE_COPY.pendingActivationNotice}</div>}
              <form className="mt-card" onSubmit={submitBooking}>
                <MtSlotPicker
                  days={days}
                  selectedDate={selectedDate}
                  onSelectDate={(d) => { setSelectedDate(d); setSelectedSlot(null); }}
                  selectedSlotId={selectedSlot?.slotId}
                  onSelectSlot={setSelectedSlot}
                />
                <MtDependentSwitcher
                  dependents={dependents}
                  value={dependentId}
                  onChange={setDependentId}
                  label={CARE_COPY.bookingForWhom}
                  onManage={onManageDependents ? openManageDependents : undefined}
                />
                <MtFormField
                  id="mt-flow-reason"
                  label={CARE_COPY.bookingReasonLabel}
                  hint={CARE_COPY.bookingReasonHint}
                  error={formError}
                >
                  <textarea
                    id="mt-flow-reason"
                    className="mt-field-input"
                    rows={3}
                    maxLength={280}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </MtFormField>
                <div className="mt-notice-warning">{CARE_COPY.bookingCutoffNotice}</div>
                <MtButton type="submit" variant="raised" disabled={submitting || !activated || !selectedSlot}>
                  {submitting ? CARE_COPY.loading : CARE_COPY.bookingConfirmButton}
                </MtButton>
              </form>
            </>
          )}
        </>
      )}
    </div>
  );
}
