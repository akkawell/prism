import 'dart:convert';

import 'package:http/http.dart' as http;

import '../models/bookmark.dart';

class AuthConfig {
  const AuthConfig({
    this.googleClientIds = const [],
    this.appleClientIds = const [],
    this.devLoginEnabled = false,
  });

  final List<String> googleClientIds;
  final List<String> appleClientIds;
  final bool devLoginEnabled;

  factory AuthConfig.fromJson(Map<String, dynamic> json) {
    return AuthConfig(
      googleClientIds: (json['googleClientIds'] as List<dynamic>?)
              ?.map((e) => e.toString())
              .toList() ??
          const [],
      appleClientIds: (json['appleClientIds'] as List<dynamic>?)
              ?.map((e) => e.toString())
              .toList() ??
          const [],
      devLoginEnabled: json['devLoginEnabled'] == true,
    );
  }
}

class SyncResponse {
  const SyncResponse({
    required this.bookmarks,
    required this.collections,
    required this.nextCursor,
    required this.hasMore,
  });

  final List<Bookmark> bookmarks;
  final List<CollectionItem> collections;
  final int nextCursor;
  final bool hasMore;
}

class ApiService {
  ApiService({required this.baseUrl});

  String baseUrl;
  String? accessToken;
  String? refreshToken;
  Future<bool> Function()? onRefreshToken;

  Uri _uri(String path) {
    final cleaned = baseUrl.endsWith('/') ? baseUrl.substring(0, baseUrl.length - 1) : baseUrl;
    return Uri.parse('$cleaned$path');
  }

  Future<Map<String, dynamic>> _request(
    String method,
    String path, {
    Map<String, dynamic>? body,
    bool retryOn401 = true,
  }) async {
    final headers = <String, String>{
      'Content-Type': 'application/json',
      if (accessToken != null && accessToken!.isNotEmpty) 'Authorization': 'Bearer $accessToken',
    };

    final uri = _uri(path);
    http.Response resp;
    if (method == 'GET') {
      resp = await http.get(uri, headers: headers).timeout(const Duration(seconds: 12));
    } else if (method == 'POST') {
      resp = await http
          .post(uri, headers: headers, body: body != null ? jsonEncode(body) : null)
          .timeout(const Duration(seconds: 15));
    } else {
      throw UnsupportedError('Unsupported HTTP method $method');
    }

    if (resp.statusCode == 401 && retryOn401 && onRefreshToken != null) {
      final ok = await onRefreshToken!();
      if (ok) {
        return _request(method, path, body: body, retryOn401: false);
      }
    }

    final decoded = resp.body.isNotEmpty
        ? Map<String, dynamic>.from(jsonDecode(resp.body) as Map)
        : <String, dynamic>{};

    if (resp.statusCode >= 400) {
      throw Exception(decoded['error']?.toString() ?? 'HTTP ${resp.statusCode}');
    }
    return decoded;
  }

  Future<AuthConfig> getAuthConfig() async {
    final json = await _request('GET', '/api/auth/config', retryOn401: false);
    return AuthConfig.fromJson(json);
  }

  Future<Map<String, dynamic>> loginDev({required String deviceName, required String platform}) {
    return _request(
      'POST',
      '/api/auth/dev',
      body: {'deviceName': deviceName, 'platform': platform},
      retryOn401: false,
    );
  }

  Future<Map<String, dynamic>> loginOAuth({
    required String provider,
    required String idToken,
    String? fullName,
    required String deviceName,
    required String platform,
  }) {
    return _request(
      'POST',
      '/api/auth/oauth/$provider',
      body: {
        'idToken': idToken,
        if (fullName != null && fullName.isNotEmpty) 'fullName': fullName,
        'deviceName': deviceName,
        'platform': platform,
      },
      retryOn401: false,
    );
  }

  Future<Map<String, dynamic>> refreshSession(String token) {
    return _request(
      'POST',
      '/api/auth/refresh',
      body: {'refreshToken': token},
      retryOn401: false,
    );
  }

  Future<SyncResponse> sync({
    required int cursor,
    required List<Map<String, dynamic>> bookmarkMutations,
    required List<Map<String, dynamic>> collectionMutations,
  }) async {
    final json = await _request(
      'POST',
      '/api/sync',
      body: {
        'cursor': cursor,
        'mutations': {
          'bookmarks': bookmarkMutations,
          'collections': collectionMutations,
        },
      },
    );

    final bms = (json['bookmarks'] as List<dynamic>? ?? [])
        .map((e) => Bookmark.fromJson(Map<String, dynamic>.from(e as Map)))
        .toList();
    final cols = (json['collections'] as List<dynamic>? ?? [])
        .map((e) => CollectionItem.fromJson(Map<String, dynamic>.from(e as Map)))
        .toList();

    return SyncResponse(
      bookmarks: bms,
      collections: cols,
      nextCursor: (json['nextCursor'] as num?)?.toInt() ?? cursor,
      hasMore: json['hasMore'] == true,
    );
  }

  Future<Map<String, dynamic>> fetchSnapshot(String bookmarkId) {
    return _request('GET', '/api/bookmarks/$bookmarkId/snapshot');
  }

  Future<Bookmark> refreshBookmark(String bookmarkId) async {
    final json = await _request('POST', '/api/bookmarks/$bookmarkId/refresh');
    return Bookmark.fromJson(Map<String, dynamic>.from(json['bookmark'] as Map));
  }

  Future<Map<String, dynamic>> importGitHubStars(String username) {
    return _request('POST', '/api/github/import-stars', body: {'username': username});
  }

  Future<Map<String, dynamic>> getAiUsage() {
    return _request('GET', '/api/ai/usage');
  }

  Future<Map<String, dynamic>> triggerAiBackfill() {
    return _request('POST', '/api/ai/backfill');
  }
}
