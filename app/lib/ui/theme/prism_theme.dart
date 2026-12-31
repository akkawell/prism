import 'package:flutter/cupertino.dart';

class PrismPalette {
  const PrismPalette({
    required this.brightness,
    required this.canvas,
    required this.surface,
    required this.surfaceSecondary,
    required this.border,
    required this.borderSubtle,
    required this.textPrimary,
    required this.textSecondary,
    required this.textTertiary,
    required this.accent,
    required this.accentSoft,
    required this.glassFill,
    required this.glassBorder,
    required this.star,
    required this.success,
    required this.successSoft,
    required this.danger,
    required this.dangerSoft,
    required this.warningBg,
    required this.warningText,
    required this.noteBg,
    required this.noteBorder,
    required this.noteText,
    required this.codeBg,
    required this.codeHeader,
    required this.shadow,
  });

  final Brightness brightness;
  final Color canvas;
  final Color surface;
  final Color surfaceSecondary;
  final Color border;
  final Color borderSubtle;
  final Color textPrimary;
  final Color textSecondary;
  final Color textTertiary;
  final Color accent;
  final Color accentSoft;
  final Color glassFill;
  final Color glassBorder;
  final Color star;
  final Color success;
  final Color successSoft;
  final Color danger;
  final Color dangerSoft;
  final Color warningBg;
  final Color warningText;
  final Color noteBg;
  final Color noteBorder;
  final Color noteText;
  final Color codeBg;
  final Color codeHeader;
  final Color shadow;

  bool get isDark => brightness == Brightness.dark;

  static const light = PrismPalette(
    brightness: Brightness.light,
    canvas: Color(0xFFF5F5F7),
    surface: Color(0xFFFFFFFF),
    surfaceSecondary: Color(0xFFECECEF),
    border: Color(0xFFE5E5EA),
    borderSubtle: Color(0xFFF0F0F3),
    textPrimary: Color(0xFF111114),
    textSecondary: Color(0xFF5A5A66),
    textTertiary: Color(0xFF8E8E98),
    accent: Color(0xFF4F46E5),
    accentSoft: Color(0xFFEEF2FF),
    glassFill: Color(0xD9FFFFFF),
    glassBorder: Color(0x88FFFFFF),
    star: Color(0xFFF59E0B),
    success: Color(0xFF16A34A),
    successSoft: Color(0xFFDCFCE7),
    danger: Color(0xFFE11D48),
    dangerSoft: Color(0xFFFFE4E6),
    warningBg: Color(0xFFFEF3C7),
    warningText: Color(0xFF92400E),
    noteBg: Color(0xFFFFFBEB),
    noteBorder: Color(0xFFFDE68A),
    noteText: Color(0xFF78350F),
    codeBg: Color(0xFF0F111A),
    codeHeader: Color(0xFF171A26),
    shadow: Color(0x0D000000),
  );

  static const dark = PrismPalette(
    brightness: Brightness.dark,
    canvas: Color(0xFF0B0C10),
    surface: Color(0xFF15171F),
    surfaceSecondary: Color(0xFF1E212B),
    border: Color(0xFF262A36),
    borderSubtle: Color(0xFF1D202A),
    textPrimary: Color(0xFFF4F5F8),
    textSecondary: Color(0xFFA0A5B5),
    textTertiary: Color(0xFF6B7184),
    accent: Color(0xFF818CF8),
    accentSoft: Color(0xFF1E2140),
    glassFill: Color(0xC91A1C26),
    glassBorder: Color(0x28FFFFFF),
    star: Color(0xFFFBBF24),
    success: Color(0xFF4ADE80),
    successSoft: Color(0xFF132A1E),
    danger: Color(0xFFFB7185),
    dangerSoft: Color(0xFF31141B),
    warningBg: Color(0xFF32250C),
    warningText: Color(0xFFFCD34D),
    noteBg: Color(0xFF241E11),
    noteBorder: Color(0xFF4A3B17),
    noteText: Color(0xFFFDE68A),
    codeBg: Color(0xFF090A0F),
    codeHeader: Color(0xFF12141E),
    shadow: Color(0x40000000),
  );

  static PrismPalette of(BuildContext context) {
    final brightness = MediaQuery.platformBrightnessOf(context);
    return brightness == Brightness.dark ? dark : light;
  }

  static const prismGradient = LinearGradient(
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
    colors: [
      Color(0xFF38BDF8),
      Color(0xFF818CF8),
      Color(0xFFF472B6),
    ],
  );
}

CupertinoThemeData buildPrismCupertinoTheme(Brightness brightness) {
  final p = brightness == Brightness.dark ? PrismPalette.dark : PrismPalette.light;
  return CupertinoThemeData(
    brightness: brightness,
    primaryColor: p.accent,
    primaryContrastingColor: CupertinoColors.white,
    scaffoldBackgroundColor: p.canvas,
    barBackgroundColor: p.glassFill,
    textTheme: CupertinoTextThemeData(
      primaryColor: p.textPrimary,
      textStyle: TextStyle(
        fontSize: 15,
        color: p.textPrimary,
        letterSpacing: -0.2,
      ),
      navTitleTextStyle: TextStyle(
        fontSize: 17,
        fontWeight: FontWeight.w600,
        color: p.textPrimary,
        letterSpacing: -0.4,
      ),
      navLargeTitleTextStyle: TextStyle(
        fontSize: 32,
        fontWeight: FontWeight.w700,
        color: p.textPrimary,
        letterSpacing: -0.9,
      ),
    ),
  );
}
