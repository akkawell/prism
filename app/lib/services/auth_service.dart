import 'dart:convert';
import 'dart:io';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:sign_in_with_apple/sign_in_with_apple.dart';

import '../models/bookmark.dart';
import 'api_service.dart';
import 'share_channel.dart';

class AuthService {
  AuthService({required this.api});

  final ApiService api;
  final _storage = const FlutterSecureStorage();
  bool _googleInitialized = false;

  static const _kServerUrl = 'server_url';
  static const _kAccess = 'access_token';
  static const _kRefresh = 'refresh_token';
  static const _kUser = 'user_profile';

  String get _platformName {
    if (Platform.isIOS) return 'ios';
    if (Platform.isAndroid) return 'android';
    if (Platform.isMacOS) return 'macos';
    return 'desktop';
  }

  Future<({String serverUrl, UserProfile? user})> restoreSession() async {
    final savedUrl = await _storage.read(key: _kServerUrl) ?? api.baseUrl;
    api.baseUrl = savedUrl;
    api.accessToken = await _storage.read(key: _kAccess);
    api.refreshToken = await _storage.read(key: _kRefresh);
    api.onRefreshToken = refresh;

    final userRaw = await _storage.read(key: _kUser);
    UserProfile? user;
    if (userRaw != null && userRaw.isNotEmpty) {
      user = UserProfile.fromJson(Map<String, dynamic>.from(jsonDecode(userRaw) as Map));
    }

    await ShareChannel.syncAuthToAppGroup(
      serverUrl: api.baseUrl,
      accessToken: api.accessToken,
      refreshToken: api.refreshToken,
    );
    return (serverUrl: savedUrl, user: user);
  }

  Future<void> setServerUrl(String url) async {
    api.baseUrl = url.trim();
    await _storage.write(key: _kServerUrl, value: api.baseUrl);
    await ShareChannel.syncAuthToAppGroup(
      serverUrl: api.baseUrl,
      accessToken: api.accessToken,
      refreshToken: api.refreshToken,
    );
  }

  Future<UserProfile> _persistSession(Map<String, dynamic> resp) async {
    final access = resp['accessToken'] as String;
    final refresh = resp['refreshToken'] as String;
    final user = UserProfile.fromJson(Map<String, dynamic>.from(resp['user'] as Map));

    api.accessToken = access;
    api.refreshToken = refresh;
    api.onRefreshToken = this.refresh;

    await _storage.write(key: _kServerUrl, value: api.baseUrl);
    await _storage.write(key: _kAccess, value: access);
    await _storage.write(key: _kRefresh, value: refresh);
    await _storage.write(key: _kUser, value: jsonEncode(user.toJson()));

    await ShareChannel.syncAuthToAppGroup(
      serverUrl: api.baseUrl,
      accessToken: access,
      refreshToken: refresh,
    );
    return user;
  }

  Future<bool> refresh() async {
    final rt = api.refreshToken ?? await _storage.read(key: _kRefresh);
    if (rt == null || rt.isEmpty) return false;
    try {
      final resp = await api.refreshSession(rt);
      await _persistSession(resp);
      return true;
    } catch (_) {
      return false;
    }
  }

  Future<UserProfile> loginDev() async {
    final resp = await api.loginDev(
      deviceName: 'Flutter $_platformName',
      platform: _platformName,
    );
    return _persistSession(resp);
  }

  Future<UserProfile> loginWithApple() async {
    final credential = await SignInWithApple.getAppleIDCredential(
      scopes: [
        AppleIDAuthorizationScopes.email,
        AppleIDAuthorizationScopes.fullName,
      ],
    );
    final idToken = credential.identityToken;
    if (idToken == null || idToken.isEmpty) {
      throw Exception('Apple 未返回有效的 identityToken');
    }
    final fullName = [credential.givenName, credential.familyName]
        .where((s) => s != null && s.trim().isNotEmpty)
        .join(' ')
        .trim();

    final resp = await api.loginOAuth(
      provider: 'apple',
      idToken: idToken,
      fullName: fullName.isNotEmpty ? fullName : null,
      deviceName: 'Prism $_platformName',
      platform: _platformName,
    );
    return _persistSession(resp);
  }

  static const defaultIosGoogleClientId =
      '895746307504-phaj6jm9iafom6nrd8l0ftahmji6lb2n.apps.googleusercontent.com';
  static const defaultWebGoogleClientId =
      '895746307504-adsuu5mj9sfmap0ai0tmre1jq161mfil.apps.googleusercontent.com';

  Future<UserProfile> loginWithGoogle({
    String? clientId,
    String? serverClientId,
  }) async {
    if (!_googleInitialized) {
      await GoogleSignIn.instance.initialize(
        clientId: Platform.isIOS || Platform.isMacOS
            ? (clientId?.isNotEmpty == true ? clientId : defaultIosGoogleClientId)
            : null,
        serverClientId:
            serverClientId?.isNotEmpty == true ? serverClientId : defaultWebGoogleClientId,
      );
      _googleInitialized = true;
    }
    final account = await GoogleSignIn.instance.authenticate();
    final idToken = account.authentication.idToken;
    if (idToken == null || idToken.isEmpty) {
      throw Exception('Google 未返回有效的 idToken');
    }
    final resp = await api.loginOAuth(
      provider: 'google',
      idToken: idToken,
      fullName: account.displayName,
      deviceName: 'Prism $_platformName',
      platform: _platformName,
    );
    return _persistSession(resp);
  }

  Future<void> signOut() async {
    api.accessToken = null;
    api.refreshToken = null;
    await _storage.delete(key: _kAccess);
    await _storage.delete(key: _kRefresh);
    await _storage.delete(key: _kUser);
    await ShareChannel.syncAuthToAppGroup(
      serverUrl: api.baseUrl,
      accessToken: null,
      refreshToken: null,
    );
  }
}
