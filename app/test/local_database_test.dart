import 'package:app/data/local_database.dart';
import 'package:app/models/bookmark.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('offline queue, GitHub language filter, README FTS5 search, and sync delta merge', () {
    final db = LocalDatabase.inMemory();
    addTearDown(db.close);

    // 1. Save offline bookmark with messy share text
    final saved = db.saveQuickBookmark(
      rawInput: '分享一个仓库 https://github.com/honojs/hono?utm_source=ios 值得看',
      tags: ['edge'],
    );
    expect(saved.type, 'github_repo');
    expect(db.getPendingMutations(), hasLength(1));

    // 2. Apply server sync delta with GitHub metadata
    db.applySyncDelta(
      bookmarks: [
        Bookmark(
          id: saved.id,
          url: saved.url,
          domain: 'github.com',
          type: 'github_repo',
          title: 'honojs/hono',
          description: 'Web framework for Cloudflare Workers',
          tags: ['edge', 'cloudflare'],
          meta: {
            'language': 'TypeScript',
            'stars': 23450,
            'topics': ['workers', 'router'],
            'archived': false,
          },
          hasSnapshot: true,
          snapshotFormat: 'markdown',
          metaStatus: 'ok',
          createdAt: saved.createdAt,
          serverUpdatedAt: 1000,
        ),
      ],
      collections: const [],
      nextCursor: 1000,
    );
    expect(db.getSyncCursor(), 1000);

    // 3. Cache offline README snapshot and search Chinese text inside it via FTS5
    db.saveCachedSnapshot(saved.id, 'markdown', '# Hono\n\n极速边缘端书签服务。');
    final hits = db.queryBookmarks(
      view: 'github',
      githubLanguage: 'TypeScript',
      query: '边缘端书签',
      sort: 'stars',
    );
    expect(hits, hasLength(1));
    expect(hits.first.githubStars, 23450);

    // 4. Soft delete via sync tombstone
    db.applySyncDelta(
      bookmarks: [hits.first.copyWith(deletedAt: 2000)],
      collections: const [],
      nextCursor: 2000,
    );
    expect(db.queryBookmarks(view: 'all'), isEmpty);
  });
}
