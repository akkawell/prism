import 'dart:async';

import '../data/local_database.dart';
import 'api_service.dart';
import 'share_channel.dart';

class SyncService {
  SyncService({required this.db, required this.api});

  final LocalDatabase db;
  final ApiService api;

  bool _syncing = false;
  Timer? _retryTimer;

  Future<bool> syncNow({void Function()? onDataUpdated}) async {
    if (_syncing || api.accessToken == null || api.accessToken!.isEmpty) {
      return false;
    }
    _syncing = true;
    try {
      // 1. Drain any bookmarks saved via iOS SwiftUI Share Extension while offline
      final sharedItems = await ShareChannel.consumeAppGroupInbox();
      for (final item in sharedItems) {
        try {
          db.saveQuickBookmark(
            rawInput: item.input,
            note: item.note,
            tags: item.tags,
          );
        } catch (_) {}
      }

      var hasMore = true;
      var hadPending = false;
      var pages = 0;

      while (hasMore && pages < 10) {
        final mutations = db.getPendingMutations();
        final bookmarkMuts = mutations
            .where((m) => m.entityType == 'bookmark')
            .map((m) => m.payload)
            .toList();
        final colMuts = mutations
            .where((m) => m.entityType == 'collection')
            .map((m) => m.payload)
            .toList();
        final maxSeq = mutations.isNotEmpty ? mutations.last.seq : 0;

        final res = await api.sync(
          cursor: db.getSyncCursor(),
          bookmarkMutations: bookmarkMuts,
          collectionMutations: colMuts,
        );

        if (maxSeq > 0) {
          db.clearMutationsUpTo(maxSeq);
        }
        db.applySyncDelta(
          bookmarks: res.bookmarks,
          collections: res.collections,
          nextCursor: res.nextCursor,
        );

        if (res.bookmarks.any((b) => b.metaStatus == 'pending')) {
          hadPending = true;
        }
        hasMore = res.hasMore;
        pages++;
      }

      onDataUpdated?.call();

      // Re-pull after 3s so newly enriched GitHub metadata & snapshots appear live
      _retryTimer?.cancel();
      if (hadPending) {
        _retryTimer = Timer(const Duration(seconds: 3), () {
          syncNow(onDataUpdated: onDataUpdated);
        });
      }
      return true;
    } catch (_) {
      return false;
    } finally {
      _syncing = false;
    }
  }

  void dispose() {
    _retryTimer?.cancel();
  }
}
