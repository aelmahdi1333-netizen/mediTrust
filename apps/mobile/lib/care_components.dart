import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';
import 'care_copy.dart';
import 'care_theme.dart';

/// Brand mark: «خيط السجل» (Navy frame + Sky vertical record-thread with 3 clinical nodes).
class MtKhaitBrandMark extends StatelessWidget {
  const MtKhaitBrandMark({super.key, this.size = 44});

  final double size;

  @override
  Widget build(BuildContext context) => Container(
        width: size,
        height: size,
        decoration: BoxDecoration(
          color: MtTokens.navyDeep,
          borderRadius: BorderRadius.circular(size * 0.28),
          border: Border.all(
            color: MtTokens.skyLight.withValues(alpha: 0.38),
          ),
        ),
        child: CustomPaint(
          painter: _KhaitMarkPainter(),
        ),
      );
}

class _KhaitMarkPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final cx = size.width / 2;
    final linePaint = Paint()
      ..color = MtTokens.skyLight
      ..strokeWidth = 2.2
      ..strokeCap = StrokeCap.round;
    canvas.drawLine(
      Offset(cx, size.height * 0.2),
      Offset(cx, size.height * 0.8),
      linePaint,
    );
    final nodeFill = Paint()..color = Colors.white;
    final nodeStroke = Paint()
      ..color = MtTokens.skyLight
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.6;
    final midFill = Paint()..color = MtTokens.skyLight;
    final r = size.width * 0.095;
    for (final frac in [0.26, 0.74]) {
      final center = Offset(cx, size.height * frac);
      canvas.drawCircle(center, r, nodeFill);
      canvas.drawCircle(center, r, nodeStroke);
    }
    canvas.drawCircle(Offset(cx, size.height * 0.5), r, midFill);
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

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
        color: MtTokens.actionPrimary,
        shape: BoxShape.circle,
      ),
      child: Text(
        CareCopy.initials(name),
        style: MtTokens.label.copyWith(color: MtTokens.inkOnAction),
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

    final isPrimaryPill =
        variant == MtButtonVariant.primary || variant == MtButtonVariant.raised;
    final button = ElevatedButton(
      onPressed: disabled ? null : onPressed,
      style: ElevatedButton.styleFrom(
        backgroundColor: bg,
        foregroundColor: fg,
        elevation: 0,
        minimumSize: Size(
          MtTokens.minTap,
          isPrimaryPill ? MtTokens.primaryButtonHeight : MtTokens.minTap,
        ),
        padding: const EdgeInsets.symmetric(
          horizontal: MtTokens.space5,
          vertical: MtTokens.space2,
        ),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(
            isPrimaryPill ? MtTokens.radiusPill : MtTokens.radiusControl,
          ),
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
  final ValueChanged<Map<String, dynamic>> onSelectSlot;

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
                onTap: () => onSelectSlot(slot),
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
    final rawId = (appointment['id']?.toString() ?? '')
        .replaceAll(RegExp(r'[^a-zA-Z0-9]'), '');
    final bookingRef =
        rawId.isNotEmpty ? 'MT-${rawId.substring(0, rawId.length < 8 ? rawId.length : 8).toUpperCase()}' : '';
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
          if (bookingRef.isNotEmpty) ...[
            const SizedBox(height: MtTokens.space1),
            Text(
              'رقم الحجز: $bookingRef',
              style: MtTokens.label.copyWith(color: MtTokens.brandAccent),
            ),
          ],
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

/// Contract Addendum 4: Cream specialty tile (#F7F3E8, 14px radius, navy label,
/// thin 1.5px navy line-art icon right of centre, bottom-left navy quarter-circle).
class MtSpecialtyTile extends StatelessWidget {
  const MtSpecialtyTile({
    super.key,
    required this.label,
    this.nameEn = '',
    required this.onTap,
  });

  final String label;
  final String nameEn;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final key = '$label $nameEn'.toLowerCase();
    final kind = (key.contains('قلب') || key.contains('cardio'))
        ? _SpecialtyIconKind.heart
        : (key.contains('عظام') || key.contains('ortho'))
            ? _SpecialtyIconKind.bone
            : (key.contains('عيون') || key.contains('ophth') || key.contains('eye'))
                ? _SpecialtyIconKind.eye
                : _SpecialtyIconKind.stethoscope;

    return Material(
      color: MtTokens.creamTile,
      borderRadius: BorderRadius.circular(MtTokens.radiusTile),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Container(
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(MtTokens.radiusTile),
            border: Border.all(color: MtTokens.borderHairline),
          ),
          child: Stack(
            children: [
              // Quarter-circle: bottom-right in RTL, bottom-left in LTR (44px radius)
              PositionedDirectional(
                start: -44,
                bottom: -44,
                child: IgnorePointer(
                  child: Container(
                    width: 88,
                    height: 88,
                    decoration: const BoxDecoration(
                      color: MtTokens.actionPrimary,
                      shape: BoxShape.circle,
                    ),
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(14, 16, 14, 20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      label,
                      textAlign: TextAlign.center,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: MtTokens.label.copyWith(
                        fontSize: 15,
                        color: MtTokens.actionPrimary,
                      ),
                    ),
                    const SizedBox(height: 18),
                    Align(
                      alignment: AlignmentDirectional.center,
                      child: FractionalTranslation(
                        translation: Offset(
                          Directionality.of(context) == TextDirection.rtl
                              ? 0.1
                              : -0.1,
                          0,
                        ),
                        child: CustomPaint(
                          size: const Size(36, 36),
                          painter: _SpecialtyLineIconPainter(kind),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

enum _SpecialtyIconKind { heart, bone, eye, stethoscope }

class _SpecialtyLineIconPainter extends CustomPainter {
  _SpecialtyLineIconPainter(this.kind);
  final _SpecialtyIconKind kind;

  @override
  void paint(Canvas canvas, Size size) {
    final p = Paint()
      ..color = MtTokens.actionPrimary
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.5
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    final w = size.width;
    final h = size.height;
    switch (kind) {
      case _SpecialtyIconKind.heart:
        final path = Path()
          ..moveTo(w * 0.5, h * 0.85)
          ..cubicTo(w * 0.1, h * 0.6, w * 0.1, h * 0.2, w * 0.36, h * 0.2)
          ..quadraticBezierTo(w * 0.5, h * 0.2, w * 0.5, h * 0.35)
          ..quadraticBezierTo(w * 0.5, h * 0.2, w * 0.64, h * 0.2)
          ..cubicTo(w * 0.9, h * 0.2, w * 0.9, h * 0.6, w * 0.5, h * 0.85);
        canvas.drawPath(path, p);
      case _SpecialtyIconKind.bone:
        canvas.drawLine(Offset(w * 0.28, h * 0.72), Offset(w * 0.72, h * 0.28), p);
        canvas.drawCircle(Offset(w * 0.24, h * 0.64), w * 0.09, p);
        canvas.drawCircle(Offset(w * 0.36, h * 0.76), w * 0.09, p);
        canvas.drawCircle(Offset(w * 0.64, h * 0.24), w * 0.09, p);
        canvas.drawCircle(Offset(w * 0.76, h * 0.36), w * 0.09, p);
      case _SpecialtyIconKind.eye:
        final eye = Path()
          ..moveTo(w * 0.1, h * 0.5)
          ..quadraticBezierTo(w * 0.5, h * 0.12, w * 0.9, h * 0.5)
          ..quadraticBezierTo(w * 0.5, h * 0.88, w * 0.1, h * 0.5);
        canvas.drawPath(eye, p);
        canvas.drawCircle(Offset(w * 0.5, h * 0.5), w * 0.14, p);
      case _SpecialtyIconKind.stethoscope:
        final tube = Path()
          ..moveTo(w * 0.25, h * 0.18)
          ..lineTo(w * 0.25, h * 0.42)
          ..arcToPoint(
            Offset(w * 0.58, h * 0.42),
            radius: Radius.circular(w * 0.16),
            clockwise: false,
          )
          ..lineTo(w * 0.58, h * 0.18);
        canvas.drawPath(tube, p);
        final stem = Path()
          ..moveTo(w * 0.42, h * 0.58)
          ..lineTo(w * 0.42, h * 0.72)
          ..arcToPoint(
            Offset(w * 0.8, h * 0.72),
            radius: Radius.circular(w * 0.19),
            clockwise: false,
          )
          ..lineTo(w * 0.8, h * 0.52);
        canvas.drawPath(stem, p);
        canvas.drawCircle(Offset(w * 0.8, h * 0.46), w * 0.08, p);
    }
  }

  @override
  bool shouldRepaint(covariant _SpecialtyLineIconPainter oldDelegate) =>
      oldDelegate.kind != kind;
}

/// Contract Addendum 4: Facility card with full-width top photo (12px radius)
/// or neutral placeholder showing facility name, pin+area, clock+hours, orange emergency pill.
class MtFacilityCard extends StatelessWidget {
  const MtFacilityCard({
    super.key,
    required this.facility,
    this.photoUrl,
    this.authToken,
    required this.onTap,
  });

  final Map<String, dynamic> facility;
  final String? photoUrl;
  final String? authToken;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final name = facility['name']?.toString() ?? '—';
    final area = [facility['area']?.toString(), facility['city']?.toString()]
        .where((e) => e != null && e.isNotEmpty)
        .join(' · ');
    final hours = facility['open24Hours'] == true
        ? CareCopy.providerOpen24
        : CareCopy.providerHoursByAppointment;
    final emergencyPhone = facility['emergencyPhone']?.toString() ?? '';

    final thumbPlaceholder = Container(
      width: 68,
      height: 68,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: MtTokens.actionPrimary,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Text(
        CareCopy.initials(name),
        style: const TextStyle(
          color: Colors.white,
          fontWeight: FontWeight.w700,
          fontSize: 18,
        ),
      ),
    );

    final thumb = (photoUrl != null && photoUrl!.isNotEmpty)
        ? ClipRRect(
            borderRadius: BorderRadius.circular(12),
            child: Image.network(
              photoUrl!,
              width: 68,
              height: 68,
              fit: BoxFit.cover,
              headers: authToken != null && authToken!.isNotEmpty
                  ? {'Authorization': 'Bearer $authToken'}
                  : null,
              errorBuilder: (_, _, _) => thumbPlaceholder,
            ),
          )
        : thumbPlaceholder;

    return MtCard(
      onTap: onTap,
      padding: const EdgeInsets.all(12),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          thumb,
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  name,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: MtTokens.sectionHead.copyWith(
                    fontSize: 15.5,
                    height: 1.3,
                    color: MtTokens.actionPrimary,
                  ),
                ),
                if (area.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Row(
                    children: [
                      const Icon(Icons.location_on_outlined,
                          size: 14, color: MtTokens.inkMuted),
                      const SizedBox(width: 4),
                      Expanded(
                        child: Text(
                          area,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: MtTokens.rowSubtitle.copyWith(fontSize: 12.5),
                        ),
                      ),
                    ],
                  ),
                ],
                const SizedBox(height: 4),
                Wrap(
                  spacing: 8,
                  runSpacing: 4,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    if (hours.isNotEmpty)
                      Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Icon(Icons.schedule_outlined,
                              size: 13, color: MtTokens.inkMuted),
                          const SizedBox(width: 3),
                          Text(
                            hours,
                            style: MtTokens.rowSubtitle.copyWith(fontSize: 12),
                          ),
                        ],
                      ),
                    if (emergencyPhone.isNotEmpty)
                      InkWell(
                        borderRadius:
                            BorderRadius.circular(MtTokens.radiusPill),
                        onTap: () => launchUrl(
                          Uri(scheme: 'tel', path: emergencyPhone),
                        ),
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 3,
                          ),
                          decoration: BoxDecoration(
                            color: Colors.white,
                            borderRadius:
                                BorderRadius.circular(MtTokens.radiusPill),
                            border: Border.all(
                              color: MtTokens.emergencyOrange,
                              width: 1,
                            ),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              const Icon(
                                Icons.call,
                                size: 12,
                                color: MtTokens.emergencyOrange,
                              ),
                              const SizedBox(width: 4),
                              Text(
                                emergencyPhone,
                                textDirection: TextDirection.ltr,
                                style: MtTokens.label.copyWith(
                                  fontSize: 12,
                                  color: MtTokens.emergencyOrange,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(width: 6),
          const Icon(
            Icons.chevron_left,
            size: 20,
            color: MtTokens.inkMuted,
          ),
        ],
      ),
    );
  }
}
