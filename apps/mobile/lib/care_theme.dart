import 'package:flutter/material.dart';

/// mediTrust design system extension (role-based tokens matching apps/web/src/styles.css).
/// Existing brandBlue (0xff163569) and Material 3 Directionality.rtl are preserved.
class MtTokens {
  MtTokens._();

  // Colour — contrast checked against WCAG AA/AAA
  static const Color actionPrimary = Color(0xff163569); // 11.4:1 on white (AAA)
  static const Color actionPrimaryHover = Color(0xff102a55);
  static const Color actionRaised = Color(0xff1d57b8); // 6.6:1 on white (AA+)
  static const Color brandAccent = Color(0xff8a6108); // 5.1:1 on #fdf6e3 (AA)
  static const Color brandAccentSurface = Color(0xfffdf6e3);

  static const Color surfaceGround = Color(0xffedf3f3); // 13.7:1 ink (AAA)
  static const Color surfaceCard = Color(0xffffffff);
  static const Color surfaceSubtle = Color(0xfff4f8fb);
  static const Color surfaceSelected = Color(0xffe2ecfb);
  static const Color primarySoft = Color(0xffbcd4fa);
  static const Color creamTile = Color(0xfff7f3e8); // Addendum 4 specialty tile
  static const Color emergencyOrange = Color(0xffc2410c); // Addendum 4 emergency call
  static const Color emergencyOrangeSurface = Color(0xfffff7ed);

  static const Color inkPrimary = Color(0xff102632);
  static const Color inkMuted = Color(0xff435b64); // 6.7:1 on white (AA+)
  static const Color inkOnAction = Color(0xffffffff);
  static const Color borderHairline = Color(0xffcfdddd);

  static const Color danger = Color(0xffa61b1b); // 6.8:1 white on danger
  static const Color dangerSurface = Color(0xfffdf2f2);
  static const Color success = Color(0xff0e6045); // 6.9:1 on successSurface
  static const Color successSurface = Color(0xffe8f5ef);
  static const Color warning = Color(0xff7a4b00); // 6.3:1 on warningSurface
  static const Color warningSurface = Color(0xfffff7e6);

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
    );
  }
}
