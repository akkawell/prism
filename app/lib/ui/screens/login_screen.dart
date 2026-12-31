import 'dart:ui';

import 'package:flutter/cupertino.dart';
import 'package:flutter/services.dart';

import '../../models/bookmark.dart';
import '../../services/api_service.dart';
import '../../services/auth_service.dart';
import '../theme/prism_theme.dart';
import '../widgets/prism_logo.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({
    super.key,
    required this.api,
    required this.auth,
    required this.onSignedIn,
  });

  final ApiService api;
  final AuthService auth;
  final void Function(UserProfile user) onSignedIn;

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  AuthConfig? _config;
  bool _loading = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _checkConfig();
  }

  Future<void> _checkConfig() async {
    try {
      final cfg = await widget.api.getAuthConfig();
      if (mounted) {
        setState(() {
          _config = cfg;
          _error = null;
        });
      }
    } catch (_) {
      // Keep UI clean; error shown only when user attempts login
    }
  }

  Future<void> _runAuth(Future<UserProfile> Function() action) async {
    HapticFeedback.lightImpact();
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final user = await action();
      widget.onSignedIn(user);
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _openServerDialog() {
    final ctrl = TextEditingController(text: widget.api.baseUrl);
    showCupertinoDialog<void>(
      context: context,
      builder: (ctx) => CupertinoAlertDialog(
        title: const Text('服务地址'),
        content: Padding(
          padding: const EdgeInsets.only(top: 12),
          child: CupertinoTextField(
            controller: ctrl,
            placeholder: 'https://prism.photon.fun',
            autocorrect: false,
            keyboardType: TextInputType.url,
          ),
        ),
        actions: [
          CupertinoDialogAction(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('取消'),
          ),
          CupertinoDialogAction(
            isDefaultAction: true,
            onPressed: () async {
              final next = ctrl.text.trim();
              Navigator.pop(ctx);
              if (next.isNotEmpty) {
                await widget.auth.setServerUrl(next);
                await _checkConfig();
              }
            },
            child: const Text('保存'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = PrismPalette.of(context);

    return CupertinoPageScaffold(
      backgroundColor: p.canvas,
      child: Stack(
        children: [
          // Subtle optical ambient prism glow
          Positioned(
            top: -120,
            left: -80,
            right: -80,
            height: 440,
            child: IgnorePointer(
              child: Container(
                decoration: BoxDecoration(
                  gradient: RadialGradient(
                    center: const Alignment(0, -0.1),
                    radius: 0.85,
                    colors: [
                      const Color(0xFF818CF8).withValues(alpha: p.isDark ? 0.22 : 0.16),
                      const Color(0xFF38BDF8).withValues(alpha: p.isDark ? 0.10 : 0.08),
                      const Color(0x00000000),
                    ],
                  ),
                ),
              ),
            ),
          ),

          SafeArea(
            child: Column(
              children: [
                // Discreet top-right gear for server URL
                Align(
                  alignment: Alignment.centerRight,
                  child: Padding(
                    padding: const EdgeInsets.only(right: 12, top: 4),
                    child: CupertinoButton(
                      padding: const EdgeInsets.all(8),
                      onPressed: _openServerDialog,
                      child: Icon(
                        CupertinoIcons.gear,
                        size: 20,
                        color: p.textTertiary,
                      ),
                    ),
                  ),
                ),

                const Spacer(flex: 3),

                // Hero brand lockup
                const PrismLogo(size: 84),
                const SizedBox(height: 24),
                Text(
                  'Prism',
                  style: TextStyle(
                    fontSize: 38,
                    fontWeight: FontWeight.w700,
                    letterSpacing: -1.4,
                    color: p.textPrimary,
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  '光影之间，留存一切值得读的页面',
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    fontSize: 15,
                    color: p.textSecondary,
                    letterSpacing: -0.2,
                  ),
                ),

                const SizedBox(height: 16),
                // Minimal subtle spectrum hairline
                Container(
                  width: 48,
                  height: 2.5,
                  decoration: BoxDecoration(
                    gradient: PrismPalette.prismGradient,
                    borderRadius: BorderRadius.circular(999),
                  ),
                ),

                const Spacer(flex: 4),

                // Bottom auth pill stack
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 28),
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 360),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        // Apple Sign-In (native iOS monochrome pill)
                        CupertinoButton(
                          padding: EdgeInsets.zero,
                          onPressed: _loading ? null : () => _runAuth(widget.auth.loginWithApple),
                          child: Container(
                            height: 52,
                            decoration: BoxDecoration(
                              color: p.isDark ? CupertinoColors.white : const Color(0xFF0E1016),
                              borderRadius: BorderRadius.circular(16),
                              boxShadow: [
                                BoxShadow(
                                  color: p.shadow,
                                  blurRadius: 16,
                                  offset: const Offset(0, 6),
                                ),
                              ],
                            ),
                            child: Row(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                AppleGlyph(
                                  size: 18,
                                  color: p.isDark ? const Color(0xFF0E1016) : CupertinoColors.white,
                                ),
                                const SizedBox(width: 9),
                                Text(
                                  '通过 Apple 登录',
                                  style: TextStyle(
                                    fontSize: 16,
                                    fontWeight: FontWeight.w600,
                                    letterSpacing: -0.3,
                                    color: p.isDark
                                        ? const Color(0xFF0E1016)
                                        : CupertinoColors.white,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                        const SizedBox(height: 12),

                        // Google Sign-In (frosted native pill with official 4-color G)
                        CupertinoButton(
                          padding: EdgeInsets.zero,
                          onPressed: _loading
                              ? null
                              : () => _runAuth(
                                    () => widget.auth.loginWithGoogle(
                                      serverClientId: _config?.googleClientIds.isNotEmpty == true
                                          ? _config!.googleClientIds.first
                                          : null,
                                    ),
                                  ),
                          child: ClipRRect(
                            borderRadius: BorderRadius.circular(16),
                            child: BackdropFilter(
                              filter: ImageFilter.blur(sigmaX: 10, sigmaY: 10),
                              child: Container(
                                height: 52,
                                decoration: BoxDecoration(
                                  color: p.surface,
                                  borderRadius: BorderRadius.circular(16),
                                  border: Border.all(color: p.border, width: 0.9),
                                ),
                                child: Row(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  children: [
                                    const GoogleGlyph(size: 18),
                                    const SizedBox(width: 10),
                                    Text(
                                      '通过 Google 登录',
                                      style: TextStyle(
                                        fontSize: 16,
                                        fontWeight: FontWeight.w600,
                                        letterSpacing: -0.3,
                                        color: p.textPrimary,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ),
                        ),

                        if (_config?.devLoginEnabled == true) ...[
                          const SizedBox(height: 12),
                          CupertinoButton(
                            onPressed: _loading ? null : () => _runAuth(widget.auth.loginDev),
                            child: Text(
                              '开发模式一键登录',
                              style: TextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.w600,
                                color: p.accent,
                              ),
                            ),
                          ),
                        ],

                        const SizedBox(height: 16),
                        SizedBox(
                          height: 22,
                          child: Center(
                            child: _loading
                                ? const CupertinoActivityIndicator(radius: 9)
                                : _error != null
                                    ? Text(
                                        _error!,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: TextStyle(fontSize: 12.5, color: p.danger),
                                      )
                                    : Text(
                                        '数据安全存储于 Cloudflare D1 & R2',
                                        style: TextStyle(fontSize: 11.5, color: p.textTertiary),
                                      ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 24),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
