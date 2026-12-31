import 'dart:math' as math;

import 'package:flutter/cupertino.dart';

class PrismLogo extends StatelessWidget {
  const PrismLogo({super.key, this.size = 56});

  final double size;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(size * 0.24),
        gradient: const RadialGradient(
          center: Alignment(0, -0.15),
          radius: 0.9,
          colors: [Color(0xFF20253A), Color(0xFF0E1019)],
        ),
        border: Border.all(
          color: const Color(0x33FFFFFF),
          width: 0.8,
        ),
        boxShadow: const [
          BoxShadow(
            color: Color(0x354F46E5),
            blurRadius: 24,
            offset: Offset(0, 10),
          ),
        ],
      ),
      child: CustomPaint(painter: _PrismMarkPainter()),
    );
  }
}

class _PrismMarkPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final h = size.height;

    // Incoming soft white beam (left)
    final inPaint = Paint()
      ..shader = LinearGradient(
        colors: [
          const Color(0x00FFFFFF),
          const Color(0xCCFFFFFF),
        ],
      ).createShader(Rect.fromLTWH(w * 0.08, h * 0.45, w * 0.34, h * 0.14))
      ..strokeWidth = w * 0.032
      ..strokeCap = StrokeCap.round;
    canvas.drawLine(Offset(w * 0.1, h * 0.56), Offset(w * 0.39, h * 0.49), inPaint);

    // Refracted subtle spectrum fan (right)
    final rayColors = [
      const Color(0xFF38BDF8),
      const Color(0xFF818CF8),
      const Color(0xFFF472B6),
    ];
    for (var i = 0; i < rayColors.length; i++) {
      final dy = (i - 1) * h * 0.075;
      final rayPaint = Paint()
        ..shader = LinearGradient(
          colors: [rayColors[i].withValues(alpha: 0.9), rayColors[i].withValues(alpha: 0.0)],
        ).createShader(Rect.fromLTWH(w * 0.60, h * 0.40, w * 0.32, h * 0.30))
        ..strokeWidth = w * 0.026
        ..strokeCap = StrokeCap.round;
      canvas.drawLine(
        Offset(w * 0.61, h * 0.50 + dy * 0.25),
        Offset(w * 0.90, h * 0.53 + dy),
        rayPaint,
      );
    }

    // Precision triangular prism
    final tri = Path()
      ..moveTo(w * 0.50, h * 0.22)
      ..lineTo(w * 0.74, h * 0.70)
      ..lineTo(w * 0.26, h * 0.70)
      ..close();

    final fillPaint = Paint()
      ..shader = const LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [
          Color(0x45FFFFFF),
          Color(0x18818CF8),
          Color(0x1238BDF8),
        ],
      ).createShader(Rect.fromLTWH(w * 0.24, h * 0.20, w * 0.52, h * 0.52));
    canvas.drawPath(tri, fillPaint);

    // Internal facet highlight
    final facet = Path()
      ..moveTo(w * 0.50, h * 0.22)
      ..lineTo(w * 0.53, h * 0.70)
      ..lineTo(w * 0.26, h * 0.70)
      ..close();
    canvas.drawPath(
      facet,
      Paint()..color = const Color(0x16FFFFFF),
    );

    // Crisp glass edge stroke
    final strokePaint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = w * 0.024
      ..strokeJoin = StrokeJoin.round
      ..shader = const LinearGradient(
        begin: Alignment.topCenter,
        end: Alignment.bottomRight,
        colors: [Color(0xEEFFFFFF), Color(0x70818CF8), Color(0x8838BDF8)],
      ).createShader(Rect.fromLTWH(w * 0.24, h * 0.20, w * 0.52, h * 0.52));
    canvas.drawPath(tri, strokePaint);
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

class GoogleGlyph extends StatelessWidget {
  const GoogleGlyph({super.key, this.size = 18});
  final double size;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: size,
      height: size,
      child: CustomPaint(painter: _GoogleGlyphPainter()),
    );
  }
}

class _GoogleGlyphPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final s = size.width;
    final stroke = s * 0.21;
    final rect = Rect.fromLTWH(stroke / 2, stroke / 2, s - stroke, s - stroke);

    Paint arcPaint(Color color) => Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke
      ..strokeCap = StrokeCap.butt;

    // Blue top-right + bar
    canvas.drawArc(rect, -0.25, 1.05, false, arcPaint(const Color(0xFF4285F4)));
    // Green bottom
    canvas.drawArc(rect, 0.80, 1.55, false, arcPaint(const Color(0xFF34A853)));
    // Yellow left
    canvas.drawArc(rect, 2.35, 1.45, false, arcPaint(const Color(0xFFFBBC05)));
    // Red top
    canvas.drawArc(rect, 3.80, 1.85, false, arcPaint(const Color(0xFFEA4335)));

    // Crossbar
    final barPaint = Paint()
      ..color = const Color(0xFF4285F4)
      ..strokeWidth = stroke
      ..strokeCap = StrokeCap.square;
    canvas.drawLine(
      Offset(s * 0.52, s * 0.50),
      Offset(s * 0.90, s * 0.50),
      barPaint,
    );
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

class AppleGlyph extends StatelessWidget {
  const AppleGlyph({super.key, this.size = 18, this.color = CupertinoColors.white});
  final double size;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: size,
      height: size,
      child: CustomPaint(painter: _AppleGlyphPainter(color)),
    );
  }
}

class _AppleGlyphPainter extends CustomPainter {
  _AppleGlyphPainter(this.color);
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final s = size.width;
    final paint = Paint()..color = color;

    // Leaf
    canvas.save();
    canvas.translate(s * 0.57, s * 0.14);
    canvas.rotate(math.pi / 5);
    canvas.drawOval(Rect.fromCenter(center: Offset.zero, width: s * 0.16, height: s * 0.28), paint);
    canvas.restore();

    // Apple silhouette
    final body = Path()
      ..moveTo(s * 0.50, s * 0.34)
      ..cubicTo(s * 0.36, s * 0.25, s * 0.16, s * 0.34, s * 0.17, s * 0.56)
      ..cubicTo(s * 0.18, s * 0.78, s * 0.32, s * 0.93, s * 0.42, s * 0.91)
      ..cubicTo(s * 0.46, s * 0.90, s * 0.48, s * 0.87, s * 0.52, s * 0.87)
      ..cubicTo(s * 0.56, s * 0.87, s * 0.58, s * 0.90, s * 0.62, s * 0.91)
      ..cubicTo(s * 0.72, s * 0.93, s * 0.82, s * 0.79, s * 0.86, s * 0.66)
      ..cubicTo(s * 0.72, s * 0.60, s * 0.71, s * 0.43, s * 0.83, s * 0.36)
      ..cubicTo(s * 0.76, s * 0.26, s * 0.62, s * 0.25, s * 0.50, s * 0.34)
      ..close();
    canvas.drawPath(body, paint);
  }

  @override
  bool shouldRepaint(covariant _AppleGlyphPainter oldDelegate) => oldDelegate.color != color;
}
