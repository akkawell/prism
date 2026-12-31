import 'dart:convert';

import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:sqlite3/sqlite3.dart';

import '../core/url_utils.dart';
import '../models/bookmark.dart';

class LocalDatabase {
  LocalDatabase._(this._db) {
    _migrate();
  }

  final Database _db;

  static Future<LocalDatabase> openDefault() async {
    final dir = await getApplicationSupportDirectory();
    final dbPath = p.join(dir.path, 'prism_local.db');
    return LocalDatabase._(sqlite3.open(dbPath));
  }

  factory LocalDatabase.inMemory() {
    return LocalDatabase._(sqlite3.openInMemory());
  }

  void close() => _db.close();

  void _migrate() {
    _db.execute('''
      CREATE TABLE IF NOT EXISTS collections (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        icon TEXT,
        color TEXT,
        rule_json TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        server_updated_at INTEGER NOT NULL DEFAULT 0,
        deleted_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS bookmarks (
        id TEXT PRIMARY KEY,
        url TEXT NOT NULL,
        raw_url TEXT,
        url_hash TEXT NOT NULL,
        domain TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'article',
        title TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        ai_summary TEXT NOT NULL DEFAULT '',
        ai_tags_json TEXT NOT NULL DEFAULT '[]',
        ai_status TEXT NOT NULL DEFAULT 'none',
        collection_id TEXT,
        tags_json TEXT NOT NULL DEFAULT '[]',
        meta_json TEXT NOT NULL DEFAULT '{}',
        favicon_url TEXT,
        cover_url TEXT,
        snapshot_format TEXT,
        has_snapshot INTEGER NOT NULL DEFAULT 0,
        is_unread INTEGER NOT NULL DEFAULT 1,
        is_starred INTEGER NOT NULL DEFAULT 0,
        is_archived INTEGER NOT NULL DEFAULT 0,
        meta_status TEXT NOT NULL DEFAULT 'pending',
        created_at INTEGER NOT NULL,
        server_updated_at INTEGER NOT NULL DEFAULT 0,
        deleted_at INTEGER
      );

      CREATE INDEX IF NOT EXISTS idx_local_bm_created ON bookmarks(created_at DESC) WHERE deleted_at IS NULL;
      CREATE INDEX IF NOT EXISTS idx_local_bm_type ON bookmarks(type) WHERE deleted_at IS NULL;
      CREATE INDEX IF NOT EXISTS idx_local_bm_url_hash ON bookmarks(url_hash);

      CREATE VIRTUAL TABLE IF NOT EXISTS bookmarks_fts USING fts5(
        bookmark_id UNINDEXED,
        title,
        description,
        note,
        domain,
        tags_text,
        snapshot_excerpt,
        tokenize = 'unicode61'
      );

      CREATE TABLE IF NOT EXISTS pending_mutations (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        action TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS local_snapshots (
        bookmark_id TEXT PRIMARY KEY,
        format TEXT NOT NULL,
        content TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS kv_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    ''');

    // Safe additive V2 migrations for existing local SQLite databases
    for (final alter in const [
      'ALTER TABLE collections ADD COLUMN color TEXT',
      'ALTER TABLE collections ADD COLUMN rule_json TEXT',
      "ALTER TABLE bookmarks ADD COLUMN ai_summary TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE bookmarks ADD COLUMN ai_tags_json TEXT NOT NULL DEFAULT '[]'",
      "ALTER TABLE bookmarks ADD COLUMN ai_status TEXT NOT NULL DEFAULT 'none'",
    ]) {
      try {
        _db.execute(alter);
      } catch (_) {}
    }
  }

  // --- Key-Value Metadata ---
  int getSyncCursor() {
    final rows = _db.select("SELECT value FROM kv_meta WHERE key = 'sync_cursor' LIMIT 1");
    if (rows.isEmpty) return 0;
    return int.tryParse(rows.first['value'] as String) ?? 0;
  }

  void setSyncCursor(int cursor) {
    _db.execute(
      "INSERT INTO kv_meta (key, value) VALUES ('sync_cursor', ?) "
      "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      [cursor.toString()],
    );
  }

  String getDisplayMode() {
    final rows = _db.select("SELECT value FROM kv_meta WHERE key = 'display_mode' LIMIT 1");
    if (rows.isEmpty) return 'grid';
    final v = rows.first['value'] as String;
    if (v == 'list' || v == 'card' || v == 'grid') return v;
    return 'grid';
  }

  void setDisplayMode(String mode) {
    final safe = (mode == 'list' || mode == 'card' || mode == 'grid') ? mode : 'grid';
    _db.execute(
      "INSERT INTO kv_meta (key, value) VALUES ('display_mode', ?) "
      "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      [safe],
    );
  }

  // --- FTS5 Indexing ---
  void _upsertFts(Bookmark bm, {String? snapshotExcerpt}) {
    var excerpt = snapshotExcerpt;
    if (excerpt == null) {
      final rows = _db.select(
        'SELECT snapshot_excerpt FROM bookmarks_fts WHERE bookmark_id = ? LIMIT 1',
        [bm.id],
      );
      excerpt = rows.isNotEmpty ? (rows.first['snapshot_excerpt'] as String? ?? '') : '';
    }
    final tagsText = [...bm.tags, ...bm.aiTags, ...bm.githubTopics].join(' ');
    final descText = [bm.description, bm.aiSummary].where((s) => s.isNotEmpty).join(' ');
    _db.execute('DELETE FROM bookmarks_fts WHERE bookmark_id = ?', [bm.id]);
    _db.execute(
      'INSERT INTO bookmarks_fts (bookmark_id, title, description, note, domain, tags_text, snapshot_excerpt) '
      'VALUES (?, ?, ?, ?, ?, ?, ?)',
      [
        bm.id,
        prepareFtsText(bm.title),
        prepareFtsText(descText),
        prepareFtsText(bm.note),
        prepareFtsText(bm.domain),
        prepareFtsText(tagsText),
        snapshotExcerpt == null ? excerpt : prepareFtsText(excerpt.length > 3000 ? excerpt.substring(0, 3000) : excerpt),
      ],
    );
  }

  void _deleteFts(String bookmarkId) {
    _db.execute('DELETE FROM bookmarks_fts WHERE bookmark_id = ?', [bookmarkId]);
  }

  // --- Local Mutations (Optimistic Offline-First) ---
  Bookmark saveQuickBookmark({
    required String rawInput,
    String? title,
    String? note,
    List<String> tags = const [],
    String? collectionId,
  }) {
    final normalized = normalizeBookmarkUrl(rawInput);
    if (normalized == null) {
      throw FormatException('未在输入中找到有效网址');
    }
    final urlHash = sha256Hex(normalized.canonicalUrl);
    final now = DateTime.now().millisecondsSinceEpoch;
    final cleanTags = tags
        .map((t) => t.trim().replaceFirst(RegExp(r'^#+'), '').toLowerCase())
        .where((t) => t.isNotEmpty)
        .toSet()
        .toList();

    final existing = _db.select('SELECT * FROM bookmarks WHERE url_hash = ? LIMIT 1', [urlHash]);
    Bookmark saved;

    if (existing.isNotEmpty) {
      final prev = Bookmark.fromJson(existing.first);
      final mergedTags = {...prev.tags, ...cleanTags}.toList();
      saved = prev.copyWith(
        title: (title != null && title.trim().isNotEmpty) ? title.trim() : prev.title,
        note: (note != null && note.trim().isNotEmpty) ? note.trim() : prev.note,
        tags: mergedTags,
        collectionId: collectionId ?? prev.collectionId,
        isUnread: prev.deletedAt != null ? true : prev.isUnread,
      );
      _upsertBookmarkRow(saved, urlHash: urlHash, forceDeletedNull: true);
    } else {
      saved = Bookmark(
        id: uuidv7(),
        url: normalized.canonicalUrl,
        rawUrl: normalized.rawUrl,
        domain: normalized.domain,
        type: normalized.type,
        title: (title != null && title.trim().isNotEmpty)
            ? title.trim()
            : deriveTitleFromUrl(normalized.canonicalUrl),
        note: note?.trim() ?? '',
        collectionId: collectionId,
        tags: cleanTags,
        createdAt: now,
        metaStatus: 'pending',
      );
      _upsertBookmarkRow(saved, urlHash: urlHash, forceDeletedNull: true);
    }

    enqueueMutation(
      entityType: 'bookmark',
      entityId: saved.id,
      action: 'upsert',
      payload: saved.toSyncMutation(action: 'upsert'),
    );
    return saved;
  }

  void updateBookmarkLocal(Bookmark bm) {
    final urlHash = sha256Hex(bm.url);
    _upsertBookmarkRow(bm, urlHash: urlHash, forceDeletedNull: true);
    enqueueMutation(
      entityType: 'bookmark',
      entityId: bm.id,
      action: 'upsert',
      payload: bm.toSyncMutation(action: 'upsert'),
    );
  }

  void deleteBookmarkLocal(String id) {
    final now = DateTime.now().millisecondsSinceEpoch;
    _db.execute('UPDATE bookmarks SET deleted_at = ? WHERE id = ?', [now, id]);
    _deleteFts(id);
    enqueueMutation(
      entityType: 'bookmark',
      entityId: id,
      action: 'delete',
      payload: {'id': id, 'action': 'delete'},
    );
  }

  void _upsertBookmarkRow(
    Bookmark bm, {
    required String urlHash,
    bool forceDeletedNull = false,
  }) {
    final delAt = forceDeletedNull ? null : bm.deletedAt;
    _db.execute(
      '''
      INSERT INTO bookmarks (
        id, url, raw_url, url_hash, domain, type, title, description, note,
        ai_summary, ai_tags_json, ai_status,
        collection_id, tags_json, meta_json, favicon_url, cover_url,
        snapshot_format, has_snapshot, is_unread, is_starred, is_archived,
        meta_status, created_at, server_updated_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        url = excluded.url,
        raw_url = excluded.raw_url,
        url_hash = excluded.url_hash,
        domain = excluded.domain,
        type = excluded.type,
        title = excluded.title,
        description = excluded.description,
        note = excluded.note,
        ai_summary = excluded.ai_summary,
        ai_tags_json = excluded.ai_tags_json,
        ai_status = excluded.ai_status,
        collection_id = excluded.collection_id,
        tags_json = excluded.tags_json,
        meta_json = excluded.meta_json,
        favicon_url = excluded.favicon_url,
        cover_url = excluded.cover_url,
        snapshot_format = excluded.snapshot_format,
        has_snapshot = excluded.has_snapshot,
        is_unread = excluded.is_unread,
        is_starred = excluded.is_starred,
        is_archived = excluded.is_archived,
        meta_status = excluded.meta_status,
        server_updated_at = excluded.server_updated_at,
        deleted_at = excluded.deleted_at
      ''',
      [
        bm.id,
        bm.url,
        bm.rawUrl,
        urlHash,
        bm.domain,
        bm.type,
        bm.title,
        bm.description,
        bm.note,
        bm.aiSummary,
        jsonEncode(bm.aiTags),
        bm.aiStatus,
        bm.collectionId,
        jsonEncode(bm.tags),
        jsonEncode(bm.meta),
        bm.faviconUrl,
        bm.coverUrl,
        bm.snapshotFormat,
        bm.hasSnapshot ? 1 : 0,
        bm.isUnread ? 1 : 0,
        bm.isStarred ? 1 : 0,
        bm.isArchived ? 1 : 0,
        bm.metaStatus,
        bm.createdAt,
        bm.serverUpdatedAt,
        delAt,
      ],
    );

    if (delAt != null) {
      _deleteFts(bm.id);
    } else {
      _upsertFts(bm);
    }
  }

  // --- Offline Mutation Queue ---
  void enqueueMutation({
    required String entityType,
    required String entityId,
    required String action,
    required Map<String, dynamic> payload,
  }) {
    _db.execute(
      'INSERT INTO pending_mutations (entity_type, entity_id, action, payload_json, created_at) '
      'VALUES (?, ?, ?, ?, ?)',
      [entityType, entityId, action, jsonEncode(payload), DateTime.now().millisecondsSinceEpoch],
    );
  }

  List<PendingMutation> getPendingMutations() {
    final rows = _db.select('SELECT * FROM pending_mutations ORDER BY seq ASC');
    return rows
        .map(
          (r) => PendingMutation(
            seq: r['seq'] as int,
            entityType: r['entity_type'] as String,
            entityId: r['entity_id'] as String,
            action: r['action'] as String,
            payload: Map<String, dynamic>.from(jsonDecode(r['payload_json'] as String) as Map),
          ),
        )
        .toList();
  }

  void clearMutationsUpTo(int maxSeq) {
    _db.execute('DELETE FROM pending_mutations WHERE seq <= ?', [maxSeq]);
  }

  // --- Apply Server Sync Delta ---
  void applySyncDelta({
    required List<Bookmark> bookmarks,
    required List<CollectionItem> collections,
    required int nextCursor,
  }) {
    _db.execute('BEGIN');
    try {
      for (final col in collections) {
        _db.execute(
          '''
          INSERT INTO collections (id, name, icon, color, rule_json, sort_order, created_at, server_updated_at, deleted_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            icon = excluded.icon,
            color = excluded.color,
            rule_json = excluded.rule_json,
            sort_order = excluded.sort_order,
            server_updated_at = excluded.server_updated_at,
            deleted_at = excluded.deleted_at
          ''',
          [
            col.id,
            col.name,
            col.icon,
            col.color,
            col.rule != null ? jsonEncode(col.rule!.toJson()) : null,
            col.sortOrder,
            col.createdAt,
            col.serverUpdatedAt,
            col.deletedAt,
          ],
        );
      }

      for (final bm in bookmarks) {
        final hash = sha256Hex(bm.url);
        _upsertBookmarkRow(bm, urlHash: hash);
      }

      setSyncCursor(nextCursor);
      _db.execute('COMMIT');
    } catch (_) {
      _db.execute('ROLLBACK');
      rethrow;
    }
  }

  // --- Offline Snapshot Cache ---
  SnapshotData? getCachedSnapshot(String bookmarkId) {
    final rows = _db.select(
      'SELECT bookmark_id, format, content, updated_at FROM local_snapshots WHERE bookmark_id = ? LIMIT 1',
      [bookmarkId],
    );
    if (rows.isEmpty) return null;
    final r = rows.first;
    return SnapshotData(
      bookmarkId: r['bookmark_id'] as String,
      format: r['format'] as String,
      content: r['content'] as String,
      updatedAt: r['updated_at'] as int,
    );
  }

  void saveCachedSnapshot(String bookmarkId, String format, String content) {
    _db.execute(
      '''
      INSERT INTO local_snapshots (bookmark_id, format, content, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(bookmark_id) DO UPDATE SET
        format = excluded.format,
        content = excluded.content,
        updated_at = excluded.updated_at
      ''',
      [bookmarkId, format, content, DateTime.now().millisecondsSinceEpoch],
    );

    // Index snapshot body locally for offline full-text search
    final rows = _db.select('SELECT * FROM bookmarks WHERE id = ? LIMIT 1', [bookmarkId]);
    if (rows.isNotEmpty) {
      final bm = Bookmark.fromJson(rows.first);
      _upsertFts(bm, snapshotExcerpt: content);
    }
  }

  CollectionItem saveCollectionLocal({
    String? id,
    required String name,
    String? icon,
    String? color,
    CollectionRule? rule,
  }) {
    final col = CollectionItem(
      id: id ?? uuidv7(),
      name: name.trim(),
      icon: icon,
      color: color,
      rule: (rule != null && !rule.isEmpty) ? rule : null,
      createdAt: DateTime.now().millisecondsSinceEpoch,
    );
    _db.execute(
      '''
      INSERT INTO collections (id, name, icon, color, rule_json, sort_order, created_at, server_updated_at, deleted_at)
      VALUES (?, ?, ?, ?, ?, 0, ?, 0, NULL)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        icon = excluded.icon,
        color = excluded.color,
        rule_json = excluded.rule_json,
        deleted_at = NULL
      ''',
      [
        col.id,
        col.name,
        col.icon,
        col.color,
        col.rule != null ? jsonEncode(col.rule!.toJson()) : null,
        col.createdAt,
      ],
    );
    enqueueMutation(
      entityType: 'collection',
      entityId: col.id,
      action: 'upsert',
      payload: col.toSyncMutation(action: 'upsert'),
    );
    return col;
  }

  void deleteCollectionLocal(String id) {
    final now = DateTime.now().millisecondsSinceEpoch;
    _db.execute('UPDATE collections SET deleted_at = ? WHERE id = ?', [now, id]);
    enqueueMutation(
      entityType: 'collection',
      entityId: id,
      action: 'delete',
      payload: {'id': id, 'action': 'delete'},
    );
  }

  bool _matchesRule(Bookmark bm, CollectionRule rule) {
    if (rule.types.isNotEmpty && !rule.types.contains(bm.type)) return false;
    if (rule.excludeArchived && bm.githubArchived) return false;
    if (rule.languages.isNotEmpty) {
      final lang = (bm.githubLanguage ?? '').toLowerCase();
      if (!rule.languages.any((l) => l.toLowerCase() == lang)) return false;
    }
    if (rule.tags.isNotEmpty) {
      final all = {...bm.allTags, ...bm.githubTopics}.map((t) => t.toLowerCase()).toSet();
      if (!rule.tags.any((t) => all.contains(t.toLowerCase()))) return false;
    }
    return true;
  }

  // --- Instant Local Queries ---
  List<Bookmark> queryBookmarks({
    String view = 'all',
    String query = '',
    String? collectionId,
    CollectionRule? rule,
    String? tag,
    String? githubLanguage,
    String sort = 'created',
    int limit = 200,
  }) {
    final where = <String>['b.deleted_at IS NULL'];
    final args = <Object?>[];

    var fromClause = 'FROM bookmarks b';
    var orderBy = 'b.created_at DESC';

    final intent = parseSearchIntent(query);
    if (intent.types != null && intent.types!.isNotEmpty) {
      where.add('b.type IN (${List.filled(intent.types!.length, '?').join(',')})');
      args.addAll(intent.types!);
    }

    final ftsQuery = toSafeFtsQuery(intent.query);
    if (intent.query.trim().isNotEmpty && ftsQuery.isNotEmpty) {
      fromClause = 'FROM bookmarks_fts JOIN bookmarks b ON b.id = bookmarks_fts.bookmark_id';
      where.add('bookmarks_fts MATCH ?');
      args.add(ftsQuery);
      orderBy = 'bm25(bookmarks_fts), b.created_at DESC';
    }

    switch (view) {
      case 'unread':
        where.add('b.is_unread = 1 AND b.is_archived = 0');
        break;
      case 'starred':
        where.add('b.is_starred = 1');
        break;
      case 'github':
        where.add("b.type LIKE 'github_%'");
        break;
      case 'untagged':
        where.add("(b.tags_json = '[]' OR b.tags_json = '') AND (b.ai_tags_json = '[]' OR b.ai_tags_json = '')");
        break;
    }

    if (collectionId != null && collectionId.isNotEmpty && (rule == null || rule.isEmpty)) {
      where.add('b.collection_id = ?');
      args.add(collectionId);
    }
    if (tag != null && tag.isNotEmpty) {
      where.add('(b.tags_json LIKE ? OR b.ai_tags_json LIKE ?)');
      args.add('%"$tag"%');
      args.add('%"$tag"%');
    }
    if (githubLanguage != null && githubLanguage.isNotEmpty) {
      where.add("json_extract(b.meta_json, '\$.language') = ?");
      args.add(githubLanguage);
    }

    if (sort == 'stars') {
      orderBy = "COALESCE(json_extract(b.meta_json, '\$.stars'), 0) DESC, b.created_at DESC";
    } else if (sort == 'pushed') {
      orderBy = "COALESCE(json_extract(b.meta_json, '\$.pushedAt'), 0) DESC, b.created_at DESC";
    }

    args.add(limit);
    final rows = _db.select(
      'SELECT b.* $fromClause WHERE ${where.join(' AND ')} ORDER BY $orderBy LIMIT ?',
      args,
    );
    var results = rows.map((r) => Bookmark.fromJson(r)).toList();
    if (rule != null && !rule.isEmpty) {
      results = results.where((bm) => _matchesRule(bm, rule)).toList();
    }
    return results;
  }

  List<LanguageFacet> getGitHubLanguages() {
    final rows = _db.select('''
      SELECT json_extract(meta_json, '\$.language') AS language, COUNT(*) AS cnt
      FROM bookmarks
      WHERE deleted_at IS NULL AND type LIKE 'github_%'
        AND json_extract(meta_json, '\$.language') IS NOT NULL
        AND json_extract(meta_json, '\$.language') != ''
      GROUP BY language
      ORDER BY cnt DESC, language ASC
      LIMIT 20
    ''');
    return rows
        .map((r) => LanguageFacet(r['language'] as String, (r['cnt'] as num).toInt()))
        .toList();
  }

  List<CollectionItem> listCollections() {
    final colRows = _db.select(
      'SELECT * FROM collections WHERE deleted_at IS NULL ORDER BY sort_order ASC, name ASC',
    );
    final allBms = _db
        .select('SELECT * FROM bookmarks WHERE deleted_at IS NULL')
        .map((r) => Bookmark.fromJson(r))
        .toList();

    return colRows.map((r) {
      final col = CollectionItem.fromJson(r);
      final count = col.isSmart
          ? allBms.where((bm) => _matchesRule(bm, col.rule!)).length
          : allBms.where((bm) => bm.collectionId == col.id).length;
      return CollectionItem(
        id: col.id,
        name: col.name,
        icon: col.icon,
        color: col.color,
        rule: col.rule,
        sortOrder: col.sortOrder,
        count: count,
        createdAt: col.createdAt,
        serverUpdatedAt: col.serverUpdatedAt,
        deletedAt: col.deletedAt,
      );
    }).toList();
  }

  void clearAllUserData() {
    _db.execute('DELETE FROM bookmarks');
    _db.execute('DELETE FROM collections');
    _db.execute('DELETE FROM bookmarks_fts');
    _db.execute('DELETE FROM pending_mutations');
    _db.execute('DELETE FROM local_snapshots');
    _db.execute('DELETE FROM kv_meta');
  }
}
