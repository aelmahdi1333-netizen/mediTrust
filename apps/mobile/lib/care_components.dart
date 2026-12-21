import 'package:flutter/material.dart';
import 'care_copy.dart';
import 'care_theme.dart';

/// 1. AppBar (RTL-safe, optional back button and trailing action)
class MtAppBar extends StatelessWidget implements PreferredSizeWidget {
  const MtAppBar({
    super.key,
    required this.title,
    this.actions,
  });

  final String title;
  final List<Widget>? actions;

  @override
  Size get preferredSize => const Size.fromHeight(kToolbarHeight);

  @override
  Widget build(BuildContext context) => AppBar(
        title: Text(title, style: MtTokens.sectionHead),
        actions: actions,
        surfaceTintColor: Colors.transparent,
        bottom: const PreferredSize(
          preferredSize: Size.fromHeight(1),
          child: Divider(height: 1, color: MtTokens.borderHairline),
        ),
      );
}

/// 2. ScreenTitle
class MtScreenTitle extends StatelessWidget {
  const MtScreenTitle({
    super.key,
    required this.title,
    this.subtitle,
    this.action,
  });

  final String title;
  final String? subtitle;
  final Widget? action;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: MtTokens.space4),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: MtTokens.screenTitle),
                  if (subtitle != null && subtitle!.isNotEmpty)
                    Text(subtitle!, style: MtTokens.rowSubtitle),
                ],
              ),
            ),
            if (action != null) ...[
              const SizedBox(width: MtTokens.space3),
              action!,
            ],
          ],
        ),
      );
}

/// 3. SectionHead
class MtSectionHead extends StatelessWidget {
  const MtSectionHead({
    super.key,
    required this.label,
    this.onViewAll,
  });

  final String label;
  final VoidCallback? onViewAll;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(
          top: MtTokens.space4,
          bottom: MtTokens.space2,
        ),
        child: Row(
          children: [
            Expanded(child: Text(label, style: MtTokens.sectionHead)),
            if (onViewAll != null)
              TextButton(
                onPressed: onViewAll,
                style: TextButton.styleFrom(
                  minimumSize: const Size(MtTokens.minTap, MtTokens.minTap),
                  foregroundColor: MtTokens.actionPrimary,
                ),
                child: const Text(CareCopy.viewAll, style: MtTokens.label),
              ),
          ],
        ),
      );
}

/// 4. Card / ListRow
class MtCard extends StatelessWidget {
  const MtCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(MtTokens.space4),
    this.onTap,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final content = Container(
      padding: padding,
      decoration: BoxDecoration(
        color: MtTokens.surfaceCard,
        borderRadius: BorderRadius.circular(MtTokens.radiusCard),
        border: Border.all(color: MtTokens.borderHairline),
      ),
      child: child,
    );
    if (onTap == null) return content;
    return Material(
      color: Colors.transparent,
      child: InkWell(
        borderRadius: BorderRadius.circular(MtTokens.radiusCard),
        onTap: onTap,
        child: content,
      ),
    );
  }
}

class MtAvatar extends StatelessWidget {
  const MtAvatar({
    super.key,
    required this.name,
    this.photoUrl,
    this.authToken,
    this.size = 48,
  });

  final String name;
  final String? photoUrl;
  final String? authToken;
  final double size;

  @override
  Widget build(BuildContext context) {
    final fallback = Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: const BoxDecoration(
        color: MtTokens.surfaceSelected,
        shape: BoxShape.circle,
      ),
      child: Text(
        CareCopy.initials(name),
        style: MtTokens.label.copyWith(color: MtTokens.actionPrimary),
      ),
    );
    if (photoUrl == null || photoUrl!.isEmpty) return fallback;
    return ClipOval(
      child: Image.network(
        photoUrl!,
        width: size,
        height: size,
        fit: BoxFit.cover,
        headers: authToken != null && authToken!.isNotEmpty
            ? {'Authorization': 'Bearer $authToken'}
            : null,
        errorBuilder: (_, _, _) => fallback,
      ),
    );
  }
}

class MtListRow extends StatelessWidget {
  const MtListRow({
    super.key,
    this.leading,
    required this.title,
    this.subtitle,
    this.meta,
    this.trailing,
    this.onTap,
  });

  final Widget? leading;
  final String title;
  final String? subtitle;
  final Widget? meta;
  final Widget? trailing;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => MtCard(
        onTap: onTap,
        padding: const EdgeInsets.symmetric(
          horizontal: MtTokens.space4,
          vertical: MtTokens.space3,
        ),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: MtTokens.minTap),
          child: Row(
            children: [
              if (leading != null) ...[
                leading!,
                const SizedBox(width: MtTokens.space3),
              ],
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title, style: MtTokens.rowTitle),
                    if (subtitle != null && subtitle!.isNotEmpty)
                      Text(subtitle!, style: MtTokens.rowSubtitle),
                    if (meta != null) ...[
                      const SizedBox(height: MtTokens.space1),
                      meta!,
                    ],
                  ],
                ),
              ),
              if (trailing != null) ...[
                const SizedBox(width: MtTokens.space2),
                trailing!,
              ] else if (onTap != null) ...[
                const SizedBox(width: MtTokens.space2),
                const Icon(Icons.chevron_right, color: MtTokens.inkMuted),
              ],
            ],
          ),
        ),
      );
}

/// 5. Button (primary, secondary, raised, destructive)
enum MtButtonVariant { primary, secondary, raised, danger }

class MtButton extends StatelessWidget {
  const MtButton({
    super.key,
    required this.label,
    this.onPressed,
    this.variant = MtButtonVariant.primary,
    this.loading = false,
    this.icon,
  });

  final String label;
  final VoidCallback? onPressed;
  final MtButtonVariant variant;
  final bool loading;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final disabled = onPressed == null || loading;
    final bg = switch (variant) {
      MtButtonVariant.primary => MtTokens.actionPrimary,
      MtButtonVariant.secondary => MtTokens.surfaceCard,
      MtButtonVariant.raised => MtTokens.actionRaised,
      MtButtonVariant.danger => MtTokens.danger,
    };
    final fg = variant == MtButtonVariant.secondary
        ? MtTokens.actionPrimary
        : MtTokens.inkOnAction;

    final child = loading
        ? SizedBox(
            width: 18,
            height: 18,
            child: CircularProgressIndicator(strokeWidth: 2, color: fg),
          )
        : Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (icon != null) ...[
                Icon(icon, size: 18, color: fg),
                const SizedBox(width: MtTokens.space2),
              ],
              Text(label, style: MtTokens.label.copyWith(color: fg)),
            ],
          );

    final button = ElevatedButton(
      onPressed: disabled ? null : onPressed,
      style: ElevatedButton.styleFrom(
        backgroundColor: bg,
        foregroundColor: fg,
        elevation: 0,
        minimumSize: const Size(MtTokens.minTap, MtTokens.minTap),
        padding: const EdgeInsets.symmetric(
          horizontal: MtTokens.space4,
          vertical: MtTokens.space2,
        ),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(MtTokens.radiusControl),
          side: variant == MtButtonVariant.secondary
              ? const BorderSide(color: MtTokens.borderHairline)
              : BorderSide.none,
        ),
      ),
      child: child,
    );

    if (variant == MtButtonVariant.raised && !disabled) {
      return DecoratedBox(
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(MtTokens.radiusControl),
          boxShadow: MtTokens.elevationRaised,
        ),
        child: button,
      );
    }
    return button;
  }
}

/// 6. Chip & StatusChip
enum MtChipTone { neutral, selected, success, warning, danger }

class MtChip extends StatelessWidget {
  const MtChip({
    super.key,
    required this.label,
    this.tone = MtChipTone.neutral,
    this.onTap,
  });

  final String label;
  final MtChipTone tone;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final (bg, fg, border) = switch (tone) {
      MtChipTone.selected => (
          MtTokens.surfaceSelected,
          MtTokens.actionPrimary,
          MtTokens.actionPrimary,
        ),
      MtChipTone.success => (
          MtTokens.successSurface,
          MtTokens.success,
          MtTokens.successSurface,
        ),
      MtChipTone.warning => (
          MtTokens.warningSurface,
          MtTokens.warning,
          MtTokens.warningSurface,
        ),
      MtChipTone.danger => (
          MtTokens.dangerSurface,
          MtTokens.danger,
          MtTokens.dangerSurface,
        ),
      MtChipTone.neutral => (
          MtTokens.surfaceSubtle,
          MtTokens.inkMuted,
          MtTokens.borderHairline,
        ),
    };
    final pill = AnimatedContainer(
      duration: MtTokens.motionDuration(context, fast: true),
      curve: MtTokens.ease,
      constraints: BoxConstraints(minHeight: onTap != null ? MtTokens.minTap : 28),
      padding: EdgeInsets.symmetric(
        horizontal: MtTokens.space3,
        vertical: onTap != null ? MtTokens.space2 : MtTokens.space1,
      ),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(MtTokens.radiusPill),
        border: Border.all(color: border),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(label, style: MtTokens.label.copyWith(color: fg)),
        ],
      ),
    );
    if (onTap == null) return pill;
    return Semantics(
      button: true,
      selected: tone == MtChipTone.selected,
      child: InkWell(
        borderRadius: BorderRadius.circular(MtTokens.radiusPill),
        onTap: onTap,
        child: pill,
      ),
    );
  }
}

class MtStatusChip extends StatelessWidget {
  const MtStatusChip({super.key, required this.status});

  final String status;

  @override
  Widget build(BuildContext context) {
    final tone = switch (status) {
      'CONFIRMED' => MtChipTone.success,
      'COMPLETED' => MtChipTone.neutral,
      'CANCELLED_BY_PATIENT' || 'CANCELLED_BY_PROVIDER' || 'NO_SHOW' =>
        MtChipTone.danger,
      _ => MtChipTone.warning,
    };
    return MtChip(
      label: CareCopy.appointmentStatuses[status] ?? status,
      tone: tone,
    );
  }
}

/// 7. EmptyState
class MtEmptyState extends StatelessWidget {
  const MtEmptyState({
    super.key,
    required this.icon,
    required this.title,
    required this.body,
    this.actionLabel,
    this.onAction,
  });

  final IconData icon;
  final String title;
  final String body;
  final String? actionLabel;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) => MtCard(
        padding: const EdgeInsets.all(MtTokens.space6),
        child: Column(
          children: [
            Icon(icon, size: 32, color: MtTokens.inkMuted),
            const SizedBox(height: MtTokens.space2),
            Text(title, style: MtTokens.sectionHead, textAlign: TextAlign.center),
            const SizedBox(height: MtTokens.space1),
            Text(body, style: MtTokens.rowSubtitle, textAlign: TextAlign.center),
            if (actionLabel != null && onAction != null) ...[
              const SizedBox(height: MtTokens.space4),
              MtButton(label: actionLabel!, onPressed: onAction),
            ],
          ],
        ),
      );
}

/// 8. LoadingState & ErrorState
class MtLoadingState extends StatelessWidget {
  const MtLoadingState({super.key, this.message = CareCopy.loading});

  final String message;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.all(MtTokens.space6),
        child: Column(
          children: [
            const CircularProgressIndicator(color: MtTokens.actionPrimary),
            const SizedBox(height: MtTokens.space3),
            Text(message, style: MtTokens.rowSubtitle),
          ],
        ),
      );
}

class MtErrorState extends StatelessWidget {
  const MtErrorState({
    super.key,
    required this.message,
    this.onRetry,
  });

  final String message;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) => MtCard(
        padding: const EdgeInsets.all(MtTokens.space5),
        child: Column(
          children: [
            const Icon(Icons.error_outline, size: 30, color: MtTokens.danger),
            const SizedBox(height: MtTokens.space2),
            const Text(CareCopy.loadErrorTitle, style: MtTokens.sectionHead),
            const SizedBox(height: MtTokens.space1),
            Text(message,
                style: MtTokens.rowSubtitle, textAlign: TextAlign.center),
            if (onRetry != null) ...[
              const SizedBox(height: MtTokens.space4),
              MtButton(
                label: CareCopy.retry,
                variant: MtButtonVariant.secondary,
                onPressed: onRetry,
              ),
            ],
          ],
        ),
      );
}

/// 9. SlotPicker (horizontal days + wrapped time grid)
class MtSlotPicker extends StatelessWidget {
  const MtSlotPicker({
    super.key,
    required this.days,
    required this.selectedDate,
    required this.selectedSlotId,
    required this.onSelectDate,
    required this.onSelectSlot,
  });

  final List<Map<String, dynamic>> days;
  final String? selectedDate;
  final String? selectedSlotId;
  final ValueChanged<String> onSelectDate;
  final ValueChanged<String> onSelectSlot;

  @override
  Widget build(BuildContext context) {
    if (days.isEmpty) {
      return const MtEmptyState(
        icon: Icons.event_busy_outlined,
        title: CareCopy.bookingNoSlotsTitle,
        body: CareCopy.bookingNoSlotsBody,
      );
    }
    final activeDay = days.firstWhere(
      (d) => d['date'] == selectedDate,
      orElse: () => days.first,
    );
    final slots = (activeDay['slots'] as List? ?? const [])
        .whereType<Map>()
        .map((e) => Map<String, dynamic>.from(e))
        .toList();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Text(CareCopy.bookingPickDay, style: MtTokens.label),
        const SizedBox(height: MtTokens.space2),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            children: [
              for (final d in days) ...[
                MtChip(
                  label: CareCopy.formatDate(d['date']?.toString()),
                  tone: d['date'] == activeDay['date']
                      ? MtChipTone.selected
                      : MtChipTone.neutral,
                  onTap: () => onSelectDate(d['date'].toString()),
                ),
                const SizedBox(width: MtTokens.space2),
              ],
            ],
          ),
        ),
        const SizedBox(height: MtTokens.space4),
        const Text(CareCopy.bookingPickSlot, style: MtTokens.label),
        const SizedBox(height: MtTokens.space2),
        Wrap(
          spacing: MtTokens.space2,
          runSpacing: MtTokens.space2,
          children: [
            for (final slot in slots)
              MtChip(
                label: CareCopy.formatTime(slot['startsAt']?.toString()),
                tone: slot['slotId'] == selectedSlotId
                    ? MtChipTone.selected
                    : MtChipTone.neutral,
                onTap: () => onSelectSlot(slot['slotId'].toString()),
              ),
          ],
        ),
      ],
    );
  }
}

/// 10. AppointmentCard
class MtAppointmentCard extends StatelessWidget {
  const MtAppointmentCard({
    super.key,
    required this.appointment,
    this.onCancel,
    this.onReschedule,
  });

  final Map<String, dynamic> appointment;
  final VoidCallback? onCancel;
  final VoidCallback? onReschedule;

  @override
  Widget build(BuildContext context) {
    final status = appointment['status']?.toString() ?? 'CONFIRMED';
    final duration = appointment['durationMinutes'] as num?;
    final dependentName = appointment['dependentName']?.toString();
    final specialty = appointment['specialtyNameAr']?.toString();
    final cancelReason = appointment['cancelReason']?.toString();
    final canModify =
        status == 'CONFIRMED' && (onCancel != null || onReschedule != null);

    return MtCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      appointment['doctorName']?.toString() ?? '—',
                      style: MtTokens.rowTitle,
                    ),
                    if (specialty != null && specialty.isNotEmpty)
                      Text(specialty, style: MtTokens.eyebrow),
                  ],
                ),
              ),
              MtStatusChip(status: status),
            ],
          ),
          const SizedBox(height: MtTokens.space2),
          Text(
            '${appointment['providerName'] ?? '—'} · ${appointment['providerArea'] ?? ''}',
            style: MtTokens.rowSubtitle,
          ),
          const SizedBox(height: MtTokens.space1),
          Wrap(
            spacing: MtTokens.space3,
            runSpacing: MtTokens.space1,
            children: [
              Text(
                CareCopy.formatDateTime(
                    appointment['scheduledFor']?.toString()),
                style: MtTokens.label,
              ),
              if (duration != null)
                Text(
                  CareCopy.appointmentMinutesLabel(duration.toInt()),
                  style: MtTokens.eyebrow,
                ),
              if (dependentName != null && dependentName.isNotEmpty)
                MtChip(label: dependentName, tone: MtChipTone.neutral),
            ],
          ),
          if (cancelReason != null && cancelReason.isNotEmpty) ...[
            const SizedBox(height: MtTokens.space2),
            Text(cancelReason,
                style: MtTokens.rowSubtitle.copyWith(color: MtTokens.danger)),
          ],
          if (canModify) ...[
            const SizedBox(height: MtTokens.space3),
            Wrap(
              spacing: MtTokens.space2,
              runSpacing: MtTokens.space2,
              children: [
                if (onReschedule != null)
                  MtButton(
                    label: CareCopy.appointmentRescheduleButton,
                    variant: MtButtonVariant.secondary,
                    onPressed: onReschedule,
                  ),
                if (onCancel != null)
                  MtButton(
                    label: CareCopy.appointmentCancelButton,
                    variant: MtButtonVariant.danger,
                    onPressed: onCancel,
                  ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

/// 11. DependentSwitcher
class MtDependentSwitcher extends StatelessWidget {
  const MtDependentSwitcher({
    super.key,
    required this.dependents,
    required this.selectedId,
    required this.onChanged,
    this.includeAll = true,
  });

  final List<Map<String, dynamic>> dependents;
  final String selectedId;
  final ValueChanged<String> onChanged;
  final bool includeAll;

  @override
  Widget build(BuildContext context) {
    if (dependents.isEmpty) return const SizedBox.shrink();
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(
        children: [
          const Text(CareCopy.dependentSwitcherLabel, style: MtTokens.eyebrow),
          const SizedBox(width: MtTokens.space2),
          if (includeAll) ...[
            MtChip(
              label: CareCopy.dependentAll,
              tone: selectedId.isEmpty
                  ? MtChipTone.selected
                  : MtChipTone.neutral,
              onTap: () => onChanged(''),
            ),
            const SizedBox(width: MtTokens.space2),
          ],
          for (final dep in dependents) ...[
            MtChip(
              label: dep['fullName']?.toString() ??
                  dep['name']?.toString() ??
                  'تابع',
              tone: selectedId == dep['id']?.toString()
                  ? MtChipTone.selected
                  : MtChipTone.neutral,
              onTap: () => onChanged(dep['id'].toString()),
            ),
            const SizedBox(width: MtTokens.space2),
          ],
        ],
      ),
    );
  }
}

/// 12. FormField
class MtFormField extends StatelessWidget {
  const MtFormField({
    super.key,
    required this.label,
    required this.child,
    this.helper,
    this.error,
  });

  final String label;
  final Widget child;
  final String? helper;
  final String? error;

  @override
  Widget build(BuildContext context) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: MtTokens.label),
          const SizedBox(height: MtTokens.space1),
          child,
          if (error != null && error!.isNotEmpty) ...[
            const SizedBox(height: MtTokens.space1),
            Text(error!,
                style: MtTokens.eyebrow.copyWith(color: MtTokens.danger)),
          ] else if (helper != null && helper!.isNotEmpty) ...[
            const SizedBox(height: MtTokens.space1),
            Text(helper!, style: MtTokens.eyebrow),
          ],
        ],
      );
}
