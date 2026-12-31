import 'package:flutter/material.dart';

import '../../models/bookmark.dart';
import '../../services/api_service.dart';
import '../../services/auth_service.dart';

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
  late final TextEditingController _serverCtrl;
  AuthConfig? _config;
  bool _loading = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _serverCtrl = TextEditingController(text: widget.api.baseUrl);
    _checkConfig();
  }

  @override
  void dispose() {
    _serverCtrl.dispose();
    super.dispose();
  }

  Future<void> _checkConfig() async {
    await widget.auth.setServerUrl(_serverCtrl.text);
    try {
      final cfg = await widget.api.getAuthConfig();
      if (mounted) {
        setState(() {
          _config = cfg;
          _error = null;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() => _error = '无法连接服务端：${_serverCtrl.text}');
      }
    }
  }

  Future<void> _runAuth(Future<UserProfile> Function() action) async {
    setState(() {
      _loading = true;
      _error = null;
    });
    await widget.auth.setServerUrl(_serverCtrl.text);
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

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      body: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 400),
            child: Card(
              elevation: 0,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(20),
                side: const BorderSide(color: Color(0xFFE2E8F0)),
              ),
              child: Padding(
                padding: const EdgeInsets.all(28),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        Container(
                          width: 44,
                          height: 44,
                          decoration: BoxDecoration(
                            color: const Color(0xFF0F172A),
                            borderRadius: BorderRadius.circular(12),
                          ),
                          child: const Icon(Icons.bookmark_rounded, color: Colors.white),
                        ),
                        const SizedBox(width: 12),
                        const Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Prism',
                                style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold),
                              ),
                              Text(
                                'Cloudflare 驱动的个人书签与 GitHub 库',
                                style: TextStyle(fontSize: 12, color: Colors.blueGrey),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 24),
                    TextField(
                      controller: _serverCtrl,
                      decoration: InputDecoration(
                        labelText: 'Cloudflare Worker 服务地址',
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                        isDense: true,
                        suffixIcon: IconButton(
                          icon: const Icon(Icons.refresh, size: 18),
                          onPressed: _checkConfig,
                        ),
                      ),
                      onSubmitted: (_) => _checkConfig(),
                    ),
                    const SizedBox(height: 18),
                    FilledButton.icon(
                      style: FilledButton.styleFrom(
                        backgroundColor: const Color(0xFF0F172A),
                        padding: const EdgeInsets.symmetric(vertical: 14),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                      onPressed: _loading ? null : () => _runAuth(widget.auth.loginWithApple),
                      icon: const Icon(Icons.apple),
                      label: const Text('通过 Apple 登录'),
                    ),
                    const SizedBox(height: 10),
                    OutlinedButton.icon(
                      style: OutlinedButton.styleFrom(
                        padding: const EdgeInsets.symmetric(vertical: 14),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                      onPressed: _loading
                          ? null
                          : () => _runAuth(
                                () => widget.auth.loginWithGoogle(
                                  serverClientId: _config?.googleClientIds.isNotEmpty == true
                                      ? _config!.googleClientIds.first
                                      : null,
                                ),
                              ),
                      icon: const Icon(Icons.g_mobiledata_rounded, size: 24),
                      label: const Text('通过 Google 登录'),
                    ),
                    if (_config?.devLoginEnabled == true) ...[
                      const SizedBox(height: 10),
                      FilledButton.tonal(
                        style: FilledButton.styleFrom(
                          padding: const EdgeInsets.symmetric(vertical: 13),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                        onPressed: _loading ? null : () => _runAuth(widget.auth.loginDev),
                        child: const Text('开发模式一键登录'),
                      ),
                    ],
                    if (_error != null) ...[
                      const SizedBox(height: 14),
                      Text(
                        _error!,
                        textAlign: TextAlign.center,
                        style: const TextStyle(color: Colors.redAccent, fontSize: 12),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
