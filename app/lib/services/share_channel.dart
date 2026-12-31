import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';

class SharedInboxItem {
  const SharedInboxItem({required this.input, this.note, this.tags = const []});

  final String input;
  final String? note;
  final List<String> tags;

  factory SharedInboxItem.fromJson(Map<String, dynamic> json) {
    return SharedInboxItem(
      input: json['input'] as String? ?? '',
      note: json['note'] as String?,
      tags: (json['tags'] as List<dynamic>?)?.map((e) => e.toString()).toList() ?? const [],
    );
  }
}

class ShareChannel {
  static const _channel = MethodChannel('com.samwell.bookmark/share');

  static void listen(void Function(String sharedText) onSharedText) {
    if (!Platform.isAndroid && !Platform.isIOS) return;
    _channel.setMethodCallHandler((call) async {
      if (call.method == 'onSharedText' && call.arguments is String) {
        final text = (call.arguments as String).trim();
        if (text.isNotEmpty) onSharedText(text);
      }
    });
  }

  static Future<String?> getInitialSharedText() async {
    if (!Platform.isAndroid && !Platform.isIOS) return null;
    try {
      final result = await _channel.invokeMethod<String>('getInitialSharedText');
      return (result != null && result.trim().isNotEmpty) ? result.trim() : null;
    } catch (_) {
      return null;
    }
  }

  static Future<List<SharedInboxItem>> consumeAppGroupInbox() async {
    if (!Platform.isIOS) return const [];
    try {
      final raw = await _channel.invokeMethod<String>('consumeAppGroupInbox');
      if (raw == null || raw.isEmpty) return const [];
      final list = jsonDecode(raw) as List<dynamic>;
      return list
          .map((e) => SharedInboxItem.fromJson(Map<String, dynamic>.from(e as Map)))
          .where((item) => item.input.isNotEmpty)
          .toList();
    } catch (_) {
      return const [];
    }
  }

  static Future<void> syncAuthToAppGroup({
    required String serverUrl,
    required String? accessToken,
    required String? refreshToken,
  }) async {
    if (!Platform.isIOS) return;
    try {
      await _channel.invokeMethod('syncAuthToAppGroup', {
        'serverUrl': serverUrl,
        'accessToken': accessToken ?? '',
        'refreshToken': refreshToken ?? '',
      });
    } catch (_) {
      // Safe no-op if App Group isn't attached yet in Xcode
    }
  }
}
