import 'dart:convert';

class Bookmark {
  const Bookmark({
    required this.id,
    required this.url,
    this.rawUrl,
    required this.domain,
    required this.type,
    required this.title,
    this.description = '',
    this.note = '',
    this.collectionId,
    this.tags = const [],
    this.meta = const {},
    this.faviconUrl,
    this.coverUrl,
    this.snapshotFormat,
    this.hasSnapshot = false,
    this.isUnread = true,
    this.isStarred = false,
    this.isArchived = false,
    this.metaStatus = 'pending',
    required this.createdAt,
    this.serverUpdatedAt = 0,
    this.deletedAt,
  });

  final String id;
  final String url;
  final String? rawUrl;
  final String domain;
  final String type;
  final String title;
  final String description;
  final String note;
  final String? collectionId;
  final List<String> tags;
  final Map<String, dynamic> meta;
  final String? faviconUrl;
  final String? coverUrl;
  final String? snapshotFormat;
  final bool hasSnapshot;
  final bool isUnread;
  final bool isStarred;
  final bool isArchived;
  final String metaStatus;
  final int createdAt;
  final int serverUpdatedAt;
  final int? deletedAt;

  bool get isGitHub => type.startsWith('github_');
  String? get githubLanguage => meta['language'] as String?;
  String? get githubLanguageColor => meta['languageColor'] as String?;
  int? get githubStars => (meta['stars'] as num?)?.toInt();
  String? get githubLicense => meta['license'] as String?;
  bool get githubArchived => meta['archived'] == true;
  int? get githubPushedAt => (meta['pushedAt'] as num?)?.toInt();
  String? get githubSnippet => meta['snippet'] as String?;
  int? get githubStartLine => (meta['startLine'] as num?)?.toInt();
  int? get githubEndLine => (meta['endLine'] as num?)?.toInt();
  String? get githubState => meta['state'] as String?;
  String? get githubKind => meta['kind'] as String?;
  List<String> get githubTopics =>
      (meta['topics'] as List<dynamic>?)?.map((e) => e.toString()).toList() ?? const [];

  Bookmark copyWith({
    String? title,
    String? description,
    String? note,
    String? collectionId,
    bool clearCollection = false,
    List<String>? tags,
    bool? isUnread,
    bool? isStarred,
    bool? isArchived,
    int? deletedAt,
    bool? hasSnapshot,
    String? snapshotFormat,
    String? metaStatus,
  }) {
    return Bookmark(
      id: id,
      url: url,
      rawUrl: rawUrl,
      domain: domain,
      type: type,
      title: title ?? this.title,
      description: description ?? this.description,
      note: note ?? this.note,
      collectionId: clearCollection ? null : (collectionId ?? this.collectionId),
      tags: tags ?? this.tags,
      meta: meta,
      faviconUrl: faviconUrl,
      coverUrl: coverUrl,
      snapshotFormat: snapshotFormat ?? this.snapshotFormat,
      hasSnapshot: hasSnapshot ?? this.hasSnapshot,
      isUnread: isUnread ?? this.isUnread,
      isStarred: isStarred ?? this.isStarred,
      isArchived: isArchived ?? this.isArchived,
      metaStatus: metaStatus ?? this.metaStatus,
      createdAt: createdAt,
      serverUpdatedAt: serverUpdatedAt,
      deletedAt: deletedAt ?? this.deletedAt,
    );
  }

  factory Bookmark.fromJson(Map<String, dynamic> json) {
    final rawTags = json['tags'];
    final tags = rawTags is List
        ? rawTags.map((e) => e.toString()).toList()
        : (json['tags_json'] is String
            ? (jsonDecode(json['tags_json'] as String) as List<dynamic>)
                .map((e) => e.toString())
                .toList()
            : <String>[]);

    final rawMeta = json['meta'];
    final meta = rawMeta is Map<String, dynamic>
        ? rawMeta
        : (json['meta_json'] is String
            ? Map<String, dynamic>.from(jsonDecode(json['meta_json'] as String) as Map)
            : <String, dynamic>{});

    return Bookmark(
      id: json['id'] as String,
      url: json['url'] as String,
      rawUrl: json['rawUrl'] as String? ?? json['raw_url'] as String?,
      domain: (json['domain'] as String?) ?? '',
      type: (json['type'] as String?) ?? 'article',
      title: (json['title'] as String?) ?? '',
      description: (json['description'] as String?) ?? '',
      note: (json['note'] as String?) ?? '',
      collectionId: json['collectionId'] as String? ?? json['collection_id'] as String?,
      tags: tags,
      meta: meta,
      faviconUrl: json['faviconUrl'] as String? ?? json['favicon_url'] as String?,
      coverUrl: json['coverUrl'] as String? ?? json['cover_url'] as String?,
      snapshotFormat: json['snapshotFormat'] as String? ?? json['snapshot_format'] as String?,
      hasSnapshot: json['hasSnapshot'] == true || json['has_snapshot'] == 1,
      isUnread: json['isUnread'] == true || json['is_unread'] == 1,
      isStarred: json['isStarred'] == true || json['is_starred'] == 1,
      isArchived: json['isArchived'] == true || json['is_archived'] == 1,
      metaStatus: (json['metaStatus'] as String?) ?? (json['meta_status'] as String?) ?? 'pending',
      createdAt: (json['createdAt'] as num?)?.toInt() ?? (json['created_at'] as num?)?.toInt() ?? 0,
      serverUpdatedAt: (json['serverUpdatedAt'] as num?)?.toInt() ??
          (json['server_updated_at'] as num?)?.toInt() ??
          0,
      deletedAt: (json['deletedAt'] as num?)?.toInt() ?? (json['deleted_at'] as num?)?.toInt(),
    );
  }

  Map<String, dynamic> toSyncMutation({String action = 'upsert'}) {
    return {
      'id': id,
      'action': action,
      'url': url,
      'title': title,
      'description': description,
      'note': note,
      'collectionId': collectionId,
      'tags': tags,
      'isUnread': isUnread,
      'isStarred': isStarred,
      'isArchived': isArchived,
      'createdAt': createdAt,
    };
  }
}

class CollectionItem {
  const CollectionItem({
    required this.id,
    required this.name,
    this.icon,
    this.sortOrder = 0,
    this.count = 0,
    this.createdAt = 0,
    this.serverUpdatedAt = 0,
    this.deletedAt,
  });

  final String id;
  final String name;
  final String? icon;
  final int sortOrder;
  final int count;
  final int createdAt;
  final int serverUpdatedAt;
  final int? deletedAt;

  factory CollectionItem.fromJson(Map<String, dynamic> json) {
    return CollectionItem(
      id: json['id'] as String,
      name: (json['name'] as String?) ?? '',
      icon: json['icon'] as String?,
      sortOrder: (json['sortOrder'] as num?)?.toInt() ?? (json['sort_order'] as num?)?.toInt() ?? 0,
      count: (json['count'] as num?)?.toInt() ?? 0,
      createdAt: (json['createdAt'] as num?)?.toInt() ?? (json['created_at'] as num?)?.toInt() ?? 0,
      serverUpdatedAt: (json['serverUpdatedAt'] as num?)?.toInt() ??
          (json['server_updated_at'] as num?)?.toInt() ??
          0,
      deletedAt: (json['deletedAt'] as num?)?.toInt() ?? (json['deleted_at'] as num?)?.toInt(),
    );
  }
}

class UserProfile {
  const UserProfile({
    required this.id,
    this.email,
    required this.displayName,
    this.avatarUrl,
  });

  final String id;
  final String? email;
  final String displayName;
  final String? avatarUrl;

  factory UserProfile.fromJson(Map<String, dynamic> json) {
    return UserProfile(
      id: json['id'] as String,
      email: json['email'] as String?,
      displayName: (json['displayName'] as String?) ?? (json['display_name'] as String?) ?? 'User',
      avatarUrl: json['avatarUrl'] as String? ?? json['avatar_url'] as String?,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'email': email,
        'displayName': displayName,
        'avatarUrl': avatarUrl,
      };
}

class PendingMutation {
  const PendingMutation({
    required this.seq,
    required this.entityType,
    required this.entityId,
    required this.action,
    required this.payload,
  });

  final int seq;
  final String entityType; // 'bookmark' | 'collection'
  final String entityId;
  final String action; // 'upsert' | 'delete'
  final Map<String, dynamic> payload;
}

class LanguageFacet {
  const LanguageFacet(this.language, this.count);
  final String language;
  final int count;
}

class SnapshotData {
  const SnapshotData({
    required this.bookmarkId,
    required this.format,
    required this.content,
    required this.updatedAt,
  });

  final String bookmarkId;
  final String format; // 'markdown' | 'html'
  final String content;
  final int updatedAt;
}
