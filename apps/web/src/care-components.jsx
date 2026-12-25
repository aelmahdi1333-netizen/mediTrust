import React, { useState } from 'react';
import {
  CARE_COPY,
  formatCareDate,
  formatCareDateTime,
  formatCareTime,
  getInitials,
} from './care-copy.js';
import { formatBookingReference } from './deep-link.js';

// Reusable inline SVG icons (no new dependency). Directional arrows mirror via .mt-dir-icon in RTL.
export function MtIcon({ name, size = 18 }) {
  const props = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: '2',
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
  };
  switch (name) {
    case 'back':
      return <span className="mt-dir-icon"><svg {...props}><path d="M15 18l-6-6 6-6" /></svg></span>;
    case 'chevron':
      return <span className="mt-dir-icon"><svg {...props}><path d="M9 18l6-6-6-6" /></svg></span>;
    case 'phone':
      return <svg {...props}><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.86 19.86 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.86 19.86 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.9.33 1.77.62 2.6a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.48-1.19a2 2 0 0 1 2.11-.45c.83.29 1.7.5 2.6.62A2 2 0 0 1 22 16.92z" /></svg>;
    case 'calendar':
      return <svg {...props}><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></svg>;
    case 'hospital':
      return <svg {...props}><path d="M3 21h18M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16M9 21v-4h6v4M12 7v6M9 10h6" /></svg>;
    case 'clock':
      return <svg {...props}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
    case 'alert':
      return <svg {...props}><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0zM12 9v4M12 17h.01" /></svg>;
    default:
      return <svg {...props}><circle cx="12" cy="12" r="9" /></svg>;
  }
}

// 6.1 AppBar
export function MtAppBar({ title, onBack, trailing }) {
  return (
    <header className="mt-app-bar">
      {onBack && (
        <button
          type="button"
          className="mt-btn mt-btn-ghost"
          onClick={onBack}
          aria-label={CARE_COPY.back}
        >
          <MtIcon name="back" />
        </button>
      )}
      <div className="mt-app-bar-title">{title}</div>
      {trailing && <div>{trailing}</div>}
    </header>
  );
}

// 6.2 Screen title block
export function MtScreenTitle({ title, subtitle, action }) {
  return (
    <div className="mt-screen-title">
      <div>
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {action && <div>{action}</div>}
    </div>
  );
}

// 6.3 Section head
export function MtSectionHead({ label, onViewAll, viewAllLabel = CARE_COPY.viewAll }) {
  return (
    <div className="mt-section-head">
      <h3>{label}</h3>
      {onViewAll && (
        <button type="button" className="quiet" onClick={onViewAll}>
          {viewAllLabel}
        </button>
      )}
    </div>
  );
}

// Avatar with real photo fallback to initials (never illustrated avatars)
export function MtAvatar({ src, name, large = false }) {
  const [failed, setFailed] = useState(false);
  const showImg = Boolean(src) && !failed;
  return (
    <div className={`mt-avatar${large ? ' mt-avatar-lg' : ''}`} aria-hidden={!showImg}>
      {showImg ? (
        <img src={src} alt={name || ''} onError={() => setFailed(true)} />
      ) : (
        <span>{getInitials(name)}</span>
      )}
    </div>
  );
}

// 6.4 Card and list row
export function MtCard({ children, className = '' }) {
  return <section className={`mt-card ${className}`.trim()}>{children}</section>;
}

export function MtListRow({ leading, title, subtitle, trailing, badge, onClick }) {
  const content = (
    <>
      {leading && <div>{leading}</div>}
      <div className="mt-list-row-body">
        <span className="mt-row-title">{title}</span>
        {subtitle && <span className="mt-row-subtitle">{subtitle}</span>}
      </div>
      {badge && <div>{badge}</div>}
      {trailing !== undefined ? trailing : onClick ? <MtIcon name="chevron" /> : null}
    </>
  );
  if (onClick) {
    return (
      <button type="button" className="mt-list-row" onClick={onClick}>
        {content}
      </button>
    );
  }
  return <div className="mt-list-row">{content}</div>;
}

// 6.5 Primary, Secondary, Raised, Pill CTA, Danger, Ghost buttons
export function MtButton({ variant = 'primary', type = 'button', disabled = false, onClick, children, ariaLabel }) {
  const cls = `mt-btn mt-btn-${variant}`;
  return (
    <button
      type={type}
      className={cls}
      disabled={disabled}
      onClick={onClick}
      aria-label={ariaLabel}
    >
      {children}
    </button>
  );
}

// 6.6 Chips: filter chip, dependent chip, status chip
export function MtChip({ selected = false, onClick, children, ariaLabel }) {
  return (
    <button
      type="button"
      className={`mt-chip${selected ? ' is-selected' : ''}`}
      aria-pressed={selected}
      aria-label={ariaLabel}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function MtStatusChip({ status, label }) {
  const tone =
    status === 'CONFIRMED'
      ? 'confirmed'
      : status === 'CANCELLED_BY_PATIENT' || status === 'CANCELLED_BY_PROVIDER' || status === 'NO_SHOW'
        ? 'cancelled'
        : status === 'WARNING' || status === 'OPEN24'
          ? 'warning'
          : 'neutral';
  return (
    <span className={`mt-status-chip mt-status-${tone}`}>
      {label || CARE_COPY.appointmentStatuses[status] || status}
    </span>
  );
}

// 6.7 Empty state
export function MtEmptyState({ icon = 'calendar', title, body, actionLabel, onAction }) {
  return (
    <div className="mt-state-box" role="status">
      <MtIcon name={icon} size={28} />
      <strong className="mt-row-title">{title}</strong>
      {body && <p>{body}</p>}
      {actionLabel && onAction && (
        <MtButton variant="secondary" onClick={onAction}>
          {actionLabel}
        </MtButton>
      )}
    </div>
  );
}

// 6.8 Loading and Error states (with retry)
export function MtLoadingState({ label = CARE_COPY.loading }) {
  return (
    <div className="mt-state-box" role="status" aria-live="polite">
      <p>{label}</p>
    </div>
  );
}

export function MtErrorState({ message = CARE_COPY.loadErrorBody, onRetry }) {
  return (
    <div className="mt-state-box mt-state-error" role="alert">
      <MtIcon name="alert" size={24} />
      <strong className="mt-row-title">{CARE_COPY.loadErrorTitle}</strong>
      <p>{message}</p>
      {onRetry && (
        <MtButton variant="secondary" onClick={onRetry}>
          {CARE_COPY.retry}
        </MtButton>
      )}
    </div>
  );
}

// 6.9 Slot picker: day strip + time grid
export function MtSlotPicker({ days = [], selectedDate, onSelectDate, selectedSlotId, onSelectSlot }) {
  if (!days.length) {
    return (
      <MtEmptyState
        icon="clock"
        title={CARE_COPY.bookingNoSlotsTitle}
        body={CARE_COPY.bookingNoSlotsBody}
      />
    );
  }
  const activeDay = days.find((d) => d.date === selectedDate) || days[0];
  const slots = activeDay?.slots || [];

  return (
    <div className="mt-list">
      <div className="mt-eyebrow">{CARE_COPY.bookingPickDay}</div>
      <div className="mt-day-strip" role="group" aria-label={CARE_COPY.bookingPickDay}>
        {days.map((d) => (
          <MtChip
            key={d.date}
            selected={d.date === activeDay.date}
            onClick={() => onSelectDate(d.date)}
          >
            <bdi dir="ltr">{formatCareDate(d.date)}</bdi>
          </MtChip>
        ))}
      </div>
      <div className="mt-eyebrow">{CARE_COPY.bookingPickSlot}</div>
      <div className="mt-time-grid" role="group" aria-label={CARE_COPY.bookingPickSlot}>
        {slots.map((slot) => (
          <button
            key={slot.slotId}
            type="button"
            className={`mt-slot-btn${slot.slotId === selectedSlotId ? ' is-selected' : ''}`}
            aria-pressed={slot.slotId === selectedSlotId}
            onClick={() => onSelectSlot(slot)}
          >
            <bdi dir="ltr">{formatCareTime(slot.startsAt)}</bdi>
          </button>
        ))}
      </div>
    </div>
  );
}

// 6.10 Appointment card
export function MtAppointmentCard({ appointment, onCancel, onReschedule, disabled = false }) {
  if (!appointment) return null;
  const isConfirmed = appointment.status === 'CONFIRMED';
  const isFuture = new Date(appointment.scheduledFor).getTime() > Date.now();
  const canModify = isConfirmed && isFuture && !disabled;
  const bookingRef = formatBookingReference(appointment.id);

  return (
    <MtCard>
      <div className="mt-section-head" style={{ flexWrap: 'wrap' }}>
        <div>
          <div className="mt-row-title">{appointment.doctorName}</div>
          <div className="mt-row-subtitle">
            {[appointment.specialtyNameAr, appointment.providerName, appointment.providerArea].filter(Boolean).join(' · ')}
          </div>
        </div>
        <MtStatusChip status={appointment.status} />
      </div>
      {bookingRef && (
        <div className="mt-row-subtitle" data-testid="booking-reference">
          {CARE_COPY.appointmentReferenceLabel}: <bdi dir="ltr"><strong>{bookingRef}</strong></bdi>
        </div>
      )}
      <div className="mt-row-subtitle">
        <bdi dir="ltr">{formatCareDateTime(appointment.scheduledFor)}</bdi>
        {' · '}
        {CARE_COPY.appointmentMinutesLabel(appointment.durationMinutes)}
        {appointment.dependentName ? ` · ${appointment.dependentName}` : ''}
      </div>
      {appointment.reason && <div className="mt-row-subtitle">{appointment.reason}</div>}
      {appointment.cancelReason && (
        <div className="mt-row-subtitle">
          {CARE_COPY.appointmentCancelReasonLabel}: {appointment.cancelReason}
        </div>
      )}
      {canModify && (onCancel || onReschedule) && (
        <div className="mt-actions-wrap">
          {onReschedule && (
            <MtButton variant="secondary" onClick={() => onReschedule(appointment)}>
              {CARE_COPY.appointmentRescheduleButton}
            </MtButton>
          )}
          {onCancel && (
            <MtButton variant="danger" onClick={() => onCancel(appointment)}>
              {CARE_COPY.appointmentCancelButton}
            </MtButton>
          )}
        </div>
      )}
    </MtCard>
  );
}

// 6.11 Dependent switcher (account holder + each dependent)
export function MtDependentSwitcher({
  dependents = [],
  value,
  onChange,
  includeAll = false,
  label = CARE_COPY.dependentSwitcherLabel,
  onManage,
}) {
  if (!dependents.length && !onManage) return null;
  return (
    <div className="mt-list" style={{ gap: 'var(--mt-space-2)' }}>
      <div className="mt-section-head">
        <span className="mt-eyebrow">{label}</span>
        {onManage && (
          <button type="button" className="quiet" onClick={onManage}>
            {CARE_COPY.manageDependents}
          </button>
        )}
      </div>
      <div className="mt-chip-row" role="group" aria-label={label}>
        {includeAll && (
          <MtChip selected={value === ''} onClick={() => onChange('')}>
            {CARE_COPY.dependentAll}
          </MtChip>
        )}
        <MtChip selected={value === 'self'} onClick={() => onChange('self')}>
          {CARE_COPY.bookingSelf}
        </MtChip>
        {dependents.map((dep) => (
          <MtChip
            key={dep.id}
            selected={value === dep.id}
            onClick={() => onChange(dep.id)}
          >
            {dep.fullName}
          </MtChip>
        ))}
      </div>
    </div>
  );
}

// 6.12 Form field (label, hint, error text, RTL-safe)
export function MtFormField({ id, label, hint, error, children }) {
  return (
    <div className="mt-field">
      {label && <label htmlFor={id}>{label}</label>}
      {children}
      {hint && !error && <span className="mt-field-hint">{hint}</span>}
      {error && <span className="mt-field-error" role="alert">{error}</span>}
    </div>
  );
}

// Contract Addendum 4: Thin 1.5px navy line-art specialty icons (no fills, no emoji)
export function MtSpecialtyIcon({ name = '' }) {
  const n = String(name || '').toLowerCase();
  const isHeart = n.includes('قلب') || n.includes('cardio');
  const isBone = n.includes('عظام') || n.includes('ortho');
  const isEye = n.includes('عيون') || n.includes('ophth') || n.includes('eye');
  const isBrain = n.includes('مخ') || n.includes('أعصاب') || n.includes('neuro');
  const isTooth = n.includes('أسنان') || n.includes('dent');
  const props = {
    width: 36,
    height: 36,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
  };
  if (isHeart) {
    return (
      <svg {...props}>
        <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z" />
        <path d="M8.5 11h2l1.2-2.2 1.6 4.4 1.2-2.2H16" />
      </svg>
    );
  }
  if (isBone) {
    return (
      <svg {...props}>
        <path d="M17.5 6.5a2 2 0 1 1-3 2.6L9.1 14.5a2 2 0 1 1-2.6 3 2 2 0 1 1-1.6-3.3l5.4-5.4a2 2 0 1 1 3.3-1.6 2 2 0 0 1 3.9-.7Z" />
      </svg>
    );
  }
  if (isEye) {
    return (
      <svg {...props}>
        <path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z" />
        <circle cx="12" cy="12" r="2.8" />
      </svg>
    );
  }
  if (isBrain) {
    return (
      <svg {...props} strokeWidth={1.75}>
        <path d="M9.5 4.5a3 3 0 0 0-3 3c-1.4.4-2.5 1.7-2.5 3.2 0 1 .5 1.9 1.2 2.5-.2.5-.2 1.1 0 1.7.4 1.3 1.6 2.2 3 2.3.4 1.3 1.6 2.3 3 2.3V4.5h-1.7Z" />
        <path d="M14.5 4.5a3 3 0 0 1 3 3c1.4.4 2.5 1.7 2.5 3.2 0 1-.5 1.9-1.2 2.5.2.5.2 1.1 0 1.7-.4 1.3-1.6 2.2-3 2.3-.4 1.3-1.6 2.3-3 2.3V4.5h1.7Z" />
      </svg>
    );
  }
  if (isTooth) {
    return (
      <svg {...props} strokeWidth={1.75}>
        <path d="M7.5 4.5c1.6-1 3.1-.3 4.5.7 1.4-1 2.9-1.7 4.5-.7 2.1 1.3 2.2 4.6 1.2 7.8-.7 2.2-1.3 7.2-2.7 7.2s-1.5-3.8-3-3.8-1.6 3.8-3 3.8-2-5-2.7-7.2c-1-3.2-.9-6.5 1.2-7.8Z" />
      </svg>
    );
  }
  return (
    <svg {...props}>
      <path d="M6 4v5a4 4 0 0 0 8 0V4" />
      <path d="M10 13v2a5 5 0 0 0 10 0v-2" />
      <circle cx="20" cy="11" r="2" />
    </svg>
  );
}

// Contract Addendum 4: Cream specialty tile (#F7F3E8, 14px radius, navy quarter-circle bottom-left)
export function MtSpecialtyTile({ specialty, onClick }) {
  return (
    <button type="button" className="mt-specialty-tile" onClick={onClick}>
      <span className="mt-specialty-tile-label">{specialty.nameAr || specialty.nameEn}</span>
      <span className="mt-specialty-tile-icon">
        <MtSpecialtyIcon name={`${specialty.nameAr || ''} ${specialty.nameEn || ''}`} />
      </span>
    </button>
  );
}

// Contract Addendum 4: Facility card with full-width photo/placeholder, pin+area, clock+hours, orange emergency pill
export function MtFacilityCard({ facility, onSelect }) {
  const [imgFailed, setImgFailed] = useState(false);
  const photoSrc = facility.photoUrl || (facility.photoPath ? `/v1/me/providers/${encodeURIComponent(facility.id)}/photo` : null);
  const showPhoto = Boolean(photoSrc) && !imgFailed;
  const areaText = [facility.area, facility.city].filter(Boolean).join(' · ');
  const hoursText = facility.open24Hours ? CARE_COPY.providerOpen24 : CARE_COPY.providerHoursByAppointment;

  return (
    <div
      className="mt-facility-card"
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(); } }}
    >
      {showPhoto ? (
        <img
          className="mt-facility-photo"
          src={photoSrc}
          alt={facility.name}
          onError={() => setImgFailed(true)}
        />
      ) : (
        <div className="mt-facility-placeholder">{facility.name}</div>
      )}
      <div className="mt-facility-body">
        <h3 className="mt-facility-name">{facility.name}</h3>
        {areaText && (
          <div className="mt-facility-meta">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
              <path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11Z" />
              <circle cx="12" cy="10" r="2.5" />
            </svg>
            <span>{areaText}</span>
          </div>
        )}
        {hoursText && (
          <div className="mt-facility-meta">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v5l3 2" />
            </svg>
            <span>{hoursText}</span>
          </div>
        )}
        {facility.emergencyPhone && (
          <a
            className="mt-emergency-pill"
            href={`tel:${facility.emergencyPhone}`}
            onClick={(e) => e.stopPropagation()}
          >
            <span className="mt-emergency-pill-icon" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
              </svg>
            </span>
            <bdi dir="ltr">{facility.emergencyPhone}</bdi>
          </a>
        )}
      </div>
    </div>
  );
}
