import 'package:flutter/material.dart';

/// mediTrust «خيط السجل» design system — strict Navy + Sky palette (zero warm/brown/amber/cream).
/// Mirrors DESIGN.md and apps/web/src/styles.css with Material 3 Directionality.rtl.
class MtTokens {
  MtTokens._();

  // Colour — strict Navy + Sky palette, contrast checked against WCAG AA/AAA
  static const Color navyDeep = Color(0xff0b1f3a); // Deep institutional navy (15.8:1 on white)
  static const Color actionPrimary = Color(0xff163569); // 11.4:1 on white (AAA)
  static const Color actionPrimaryHover = Color(0xff0f2750);
  static const Color actionRaised = Color(0xff0284c7); // Crisp sky primary CTA
  static const Color skyLight = Color(0xff38bdf8); // Luminous sky accent on dark navy
  static const Color brandAccent = Color(0xff0369a1); // 5.9:1 on white (AA+)
  static const Color brandAccentSurface = Color(0xffe0f2fe); // Cool sky wash

  static const Color surfaceGround = Color(0xfff4f8fc); // Cool porcelain page ground
  static const Color surfaceCard = Color(0xffffffff);
  static const Color surfaceSubtle = Color(0xfff0f7ff); // Cool sky porcelain
  static const Color surfaceSelected = Color(0xffe0f2fe);
  static const Color primarySoft = Color(0xffbae6fd);
  static const Color creamTile = Color(0xfff0f7ff); // Cool sky porcelain specialty tile (zero cream)
  static const Color emergencyOrange = Color(0xffb91c1c); // Clinical crimson emergency action (6.4:1 on white)
  static const Color emergencyOrangeSurface = Color(0xfffef2f2);

  static const Color inkPrimary = Color(0xff0b1f3a);
  static const Color inkMuted = Color(0xff475e75); // 6.5:1 on white (AA+)
  static const Color inkOnAction = Color(0xffffffff);
  static const Color borderHairline = Color(0xffd7e3f0);

  static const Color danger = Color(0xffb91c1c); // 6.4:1 white on danger
  static const Color dangerSurface = Color(0xfffef2f2);
  static const Color success = Color(0xff0e6045); // 6.9:1 on successSurface
  static const Color successSurface = Color(0xffe8f5ef);
  static const Color warning = Color(0xff0c4a6e); // Cool sky notice (8.5:1 on #e0f2fe AAA)
  static const Color warningSurface = Color(0xffe0f2fe);

  // Spacing (4px base)
  static const double space1 = 4;
  static const double space2 = 8;
  static const double space3 = 12;
  static const double space4 = 16;
  static const double space5 = 20;
  static const double space6 = 24;
  static const double space8 = 32;
  static const double space10 = 40;

  // Radii
  static const double radiusCard = 16;
  static const double radiusTile = 14;
  static const double radiusPhoto = 12;
  static const double radiusControl = 10;
  static const double radiusPill = 999;

  // Minimum accessible tap target & primary pill height (Addendum 4)
  static const double minTap = 44;
  static const double primaryButtonHeight = 48;

  // Motion
  static const Duration durationFast = Duration(milliseconds: 140);
  static const Duration durationNormal = Duration(milliseconds: 200);
  static const Curve ease = Cubic(0.2, 0, 0, 1);

  static Duration motionDuration(BuildContext context, {bool fast = false}) {
    final reduce = MediaQuery.maybeOf(context)?.disableAnimations ?? false;
    if (reduce) return Duration.zero;
    return fast ? durationFast : durationNormal;
  }

  // Elevation — strictly reserved for the single raised action
  static const List<BoxShadow> elevationRaised = [
    BoxShadow(
      color: Color(0x3d1d57b8),
      blurRadius: 16,
      offset: Offset(0, 6),
    ),
  ];

  // 6-step Arabic-first type scale (zero tracking, 1.6–1.75 line height)
  static const TextStyle screenTitle = TextStyle(
    fontSize: 24,
    height: 1.6,
    fontWeight: FontWeight.w700,
    letterSpacing: 0,
    color: inkPrimary,
  );

  static const TextStyle sectionHead = TextStyle(
    fontSize: 18,
    height: 1.6,
    fontWeight: FontWeight.w700,
    letterSpacing: 0,
    color: inkPrimary,
  );

  static const TextStyle rowTitle = TextStyle(
    fontSize: 16,
    height: 1.65,
    fontWeight: FontWeight.w600,
    letterSpacing: 0,
    color: inkPrimary,
  );

  static const TextStyle rowSubtitle = TextStyle(
    fontSize: 14,
    height: 1.7,
    fontWeight: FontWeight.w400,
    letterSpacing: 0,
    color: inkMuted,
  );

  static const TextStyle label = TextStyle(
    fontSize: 13,
    height: 1.6,
    fontWeight: FontWeight.w600,
    letterSpacing: 0,
    color: inkPrimary,
  );

  static const TextStyle eyebrow = TextStyle(
    fontSize: 12,
    height: 1.6,
    fontWeight: FontWeight.w600,
    letterSpacing: 0,
    color: inkMuted,
  );

  static ThemeData buildTheme() {
    final scheme = ColorScheme.fromSeed(
      seedColor: actionPrimary,
      primary: actionPrimary,
      secondary: actionPrimaryHover,
      surface: surfaceCard,
      error: danger,
    );
    return ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      scaffoldBackgroundColor: surfaceGround,
      dividerColor: borderHairline,
      textTheme: const TextTheme(
        headlineMedium: screenTitle,
        titleLarge: sectionHead,
        titleMedium: rowTitle,
        bodyMedium: rowSubtitle,
        labelLarge: label,
        labelSmall: eyebrow,
      ),
      cardTheme: CardThemeData(
        color: surfaceCard,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(radiusCard),
          side: const BorderSide(color: borderHairline),
        ),
        margin: EdgeInsets.zero,
      ),
      appBarTheme: const AppBarTheme(
        backgroundColor: surfaceCard,
        foregroundColor: inkPrimary,
        elevation: 0,
        scrolledUnderElevation: 0,
        centerTitle: false,
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: surfaceCard,
        indicatorColor: surfaceSelected,
        surfaceTintColor: Colors.transparent,
        iconTheme: WidgetStateProperty.resolveWith((states) {
          final selected = states.contains(WidgetState.selected);
          return IconThemeData(color: selected ? navyDeep : inkMuted);
        }),
        labelTextStyle: WidgetStateProperty.resolveWith((states) {
          final selected = states.contains(WidgetState.selected);
          return TextStyle(
            fontSize: 12,
            fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
            color: selected ? navyDeep : inkMuted,
          );
        }),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: actionPrimary,
          foregroundColor: inkOnAction,
          minimumSize: const Size(0, primaryButtonHeight),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(radiusPill),
          ),
        ),
      ),
    );
  }
}
