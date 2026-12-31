import 'package:flutter/cupertino.dart';
import 'package:flutter/services.dart';

import '../../models/bookmark.dart';
import '../theme/prism_theme.dart';

String _formatStars(int n) {
  if (n >= 1000) return '${(n / 1000).toStringAsFixed(n >= 10000 ? 0 : 1)}k';
  return '$n';
}

String _formatRelative(int? ts) {
  if (ts == null || ts <= 0) return '';
  final diff = DateTime.now().millisecondsSinceEpoch - ts;
  final days = diff ~/ 86400000;
  if (days <= 0) return '今天';
  if (days < 30) return '$days天前';
  final months = days ~/ 30;
  if (months < 12) return '$months月前';
  return '${months ~/ 12}年前';
}

Color _parseHexColor(String? hex) {
  if (hex == null || hex.isEmpty) return const Color(0xFF64748B);
  final clean = hex.replaceFirst('#', '');
  if (clean.length == 6) {
    final val = int.tryParse('FF$clean', radix: 16);
    if (val != null) return Color(val);
  }
  return const Color(0xFF64748B);
}

class BookmarkCardWidget extends StatelessWidget {
  const BookmarkCardWidget({
    super.key,
    required this.bookmark,
    required this.onTap,
    required this.onToggleStar,
    required this.onToggleRead,
    required this.onDelete,
    this.onTapTag,
    this.onCopyUrl,
    this.isSelected = false,
    this.compact = false,
    this.isFirst = false,
    this.isLast = false,
  });

  final Bookmark bookmark;
  final VoidCallback onTap;
  final VoidCallback onToggleStar;
  final VoidCallback onToggleRead;
  final VoidCallback onDelete;
  final void Function(String tag)? onTapTag;
  final VoidCallback? onCopyUrl;
  final bool isSelected;
  final bool compact;
  final bool isFirst;
  final bool isLast;

  Widget _buildSourceLeading(PrismPalette p, {double size = 18}) {
    final radius = size >= 24 ? 7.0 : 5.0;
    if (bookmark.isGitHub) {
      return Container(
        width: size,
        height: size,
        decoration: BoxDecoration(
          color: p.isDark ? const Color(0xFF2B3040) : const Color(0xFF18181B),
          borderRadius: BorderRadius.circular(radius),
        ),
        alignment: Alignment.center,
        child: Icon(
          bookmark.type == 'github_code'
              ? CupertinoIcons.chevron_left_slash_chevron_right
              : bookmark.type == 'github_issue'
                  ? CupertinoIcons.smallcircle_circle
                  : CupertinoIcons.cube_box,
          size: size * 0.56,
          color: CupertinoColors.white,
        ),
      );
    }

    final letter = bookmark.domain.isNotEmpty ? bookmark.domain[0].toUpperCase() : '•';
    final fallback = Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: p.surfaceSecondary,
        borderRadius: BorderRadius.circular(radius),
      ),
      alignment: Alignment.center,
      child: Text(
        letter,
        style: TextStyle(fontSize: size * 0.5, fontWeight: FontWeight.w700, color: p.textSecondary),
      ),
    );

    if (bookmark.faviconUrl != null && bookmark.faviconUrl!.startsWith('http')) {
      return ClipRRect(
        borderRadius: BorderRadius.circular(radius - 1),
        child: Image.network(
          bookmark.faviconUrl!,
          width: size,
          height: size,
          fit: BoxFit.cover,
          errorBuilder: (_, _, _) => fallback,
        ),
      );
    }
    return fallback;
  }

  Widget _buildCompactRow(PrismPalette p) {
    final radius = BorderRadius.vertical(
      top: Radius.circular(isFirst ? 16 : 0),
      bottom: Radius.circular(isLast ? 16 : 0),
    );

    final metaParts = <String>[
      bookmark.isGitHub
          ? (bookmark.type == 'github_repo' && bookmark.githubLanguage != null
              ? bookmark.githubLanguage!
              : 'GitHub')
          : bookmark.domain,
      if (bookmark.type == 'github_repo' && bookmark.githubStars != null)
        '★ ${_formatStars(bookmark.githubStars!)}',
      if (bookmark.githubArchived) 'Archived',
      if (bookmark.tags.isNotEmpty) '#${bookmark.tags.first}',
    ];

    return Container(
      decoration: BoxDecoration(
        color: isSelected ? p.accentSoft : p.surface,
        borderRadius: radius,
        border: Border(
          top: isFirst ? BorderSide(color: p.border, width: 0.6) : BorderSide.none,
          bottom: BorderSide(color: isLast ? p.border : p.borderSubtle, width: 0.6),
          left: BorderSide(color: p.border, width: 0.6),
          right: BorderSide(color: p.border, width: 0.6),
        ),
      ),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
      child: Row(
        children: [
          _buildSourceLeading(p, size: 28),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  bookmark.title.isNotEmpty ? bookmark.title : bookmark.url,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w600,
                    letterSpacing: -0.25,
                    color: p.textPrimary,
                  ),
                ),
                const SizedBox(height: 2.5),
                Text(
                  metaParts.join(' · '),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 12,
                    color: p.textSecondary,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          if (bookmark.hasSnapshot)
            Padding(
              padding: const EdgeInsets.only(right: 5),
              child: Icon(
                CupertinoIcons.bolt_horizontal_circle_fill,
                size: 13,
                color: p.success.withValues(alpha: 0.85),
              ),
            ),
          if (bookmark.isStarred)
            Padding(
              padding: const EdgeInsets.only(right: 5),
              child: Icon(CupertinoIcons.star_fill, size: 13, color: p.star),
            ),
          if (bookmark.isUnread)
            Container(
              width: 6,
              height: 6,
              margin: const EdgeInsets.only(right: 4),
              decoration: BoxDecoration(color: p.accent, shape: BoxShape.circle),
            ),
          Icon(CupertinoIcons.chevron_right, size: 13, color: p.textTertiary),
        ],
      ),
    );
  }

  Widget _buildCardSurface(BuildContext context, PrismPalette p, {bool inPreview = false}) {
    final hasCover = !bookmark.isGitHub &&
        bookmark.coverUrl != null &&
        bookmark.coverUrl!.startsWith('http');

    final cardContent = Container(
      width: double.infinity,
      padding: const EdgeInsets.all(15),
      decoration: BoxDecoration(
        color: p.surface,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(
          color: isSelected ? p.accent : p.border,
          width: isSelected ? 1.4 : 0.7,
        ),
        boxShadow: inPreview
            ? null
            : [
                BoxShadow(
                  color: p.shadow,
                  blurRadius: 12,
                  offset: const Offset(0, 3),
                ),
              ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          // Tier 1: Source header row (ultra quiet)
          Row(
            children: [
              _buildSourceLeading(p),
              const SizedBox(width: 7),
              Expanded(
                child: Text(
                  bookmark.isGitHub
                      ? (bookmark.type == 'github_code'
                          ? 'GitHub Code'
                          : bookmark.type == 'github_issue'
                              ? (bookmark.githubKind == 'pr' ? 'Pull Request' : 'Issue')
                              : bookmark.type == 'github_gist'
                                  ? 'Gist'
                                  : (bookmark.meta['owner'] as String? ?? 'github.com'))
                      : bookmark.domain,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w500,
                    color: p.textSecondary,
                  ),
                ),
              ),
              if (bookmark.githubArchived) ...[
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                  decoration: BoxDecoration(
                    color: p.warningBg,
                    borderRadius: BorderRadius.circular(6),
                  ),
                  child: Text(
                    'Archived',
                    style: TextStyle(
                      fontSize: 10,
                      fontWeight: FontWeight.w700,
                      color: p.warningText,
                    ),
                  ),
                ),
                const SizedBox(width: 6),
              ],
              if (bookmark.type == 'github_code' && bookmark.githubStartLine != null) ...[
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                  decoration: BoxDecoration(
                    color: p.accentSoft,
                    borderRadius: BorderRadius.circular(6),
                  ),
                  child: Text(
                    bookmark.githubEndLine != null &&
                            bookmark.githubEndLine != bookmark.githubStartLine
                        ? 'L${bookmark.githubStartLine}–${bookmark.githubEndLine}'
                        : 'L${bookmark.githubStartLine}',
                    style: TextStyle(
                      fontSize: 10,
                      fontFamily: 'Menlo',
                      fontWeight: FontWeight.w600,
                      color: p.accent,
                    ),
                  ),
                ),
                const SizedBox(width: 6),
              ],
              if (bookmark.hasSnapshot)
                Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: Icon(
                    CupertinoIcons.bolt_horizontal_circle_fill,
                    size: 13,
                    color: p.success.withValues(alpha: 0.85),
                  ),
                ),
              if (bookmark.isStarred)
                Padding(
                  padding: const EdgeInsets.only(right: 5),
                  child: Icon(CupertinoIcons.star_fill, size: 13, color: p.star),
                ),
              if (bookmark.isUnread)
                Container(
                  width: 6,
                  height: 6,
                  decoration: BoxDecoration(color: p.accent, shape: BoxShape.circle),
                )
              else
                Text(
                  _formatRelative(bookmark.createdAt),
                  style: TextStyle(fontSize: 11, color: p.textTertiary),
                ),
            ],
          ),
          const SizedBox(height: 9),

          // Tier 2: Crisp title + optional thumbnail
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      bookmark.title.isNotEmpty ? bookmark.title : bookmark.url,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 15.5,
                        fontWeight: FontWeight.w600,
                        letterSpacing: -0.3,
                        height: 1.32,
                        color: p.textPrimary,
                      ),
                    ),
                    if (bookmark.description.isNotEmpty) ...[
                      const SizedBox(height: 5),
                      Text(
                        bookmark.description,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 13.5,
                          height: 1.42,
                          color: p.textSecondary,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              if (hasCover) ...[
                const SizedBox(width: 12),
                ClipRRect(
                  borderRadius: BorderRadius.circular(11),
                  child: Image.network(
                    bookmark.coverUrl!,
                    width: 60,
                    height: 60,
                    fit: BoxFit.cover,
                    errorBuilder: (_, _, _) => const SizedBox.shrink(),
                  ),
                ),
              ],
            ],
          ),

          // GitHub code window (Raycast-inspired)
          if ((bookmark.type == 'github_code' || bookmark.type == 'github_gist') &&
              bookmark.githubSnippet != null &&
              bookmark.githubSnippet!.isNotEmpty) ...[
            const SizedBox(height: 10),
            ClipRRect(
              borderRadius: BorderRadius.circular(11),
              child: Container(
                width: double.infinity,
                color: p.codeBg,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                      color: p.codeHeader,
                      child: Row(
                        children: [
                          for (final c in [
                            const Color(0xFFFF5F56),
                            const Color(0xFFFFBD2E),
                            const Color(0xFF27C93F),
                          ]) ...[
                            Container(
                              width: 7,
                              height: 7,
                              decoration: BoxDecoration(color: c, shape: BoxShape.circle),
                            ),
                            const SizedBox(width: 5),
                          ],
                          const SizedBox(width: 4),
                          Expanded(
                            child: Text(
                              (bookmark.meta['filePath'] as String?) ?? 'snippet',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                color: Color(0xFF8B949E),
                                fontSize: 10.5,
                                fontFamily: 'Menlo',
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsets.all(10),
                      child: Text(
                        bookmark.githubSnippet!,
                        maxLines: 5,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          color: Color(0xFFE6EDF3),
                          fontFamily: 'Menlo',
                          fontSize: 11,
                          height: 1.48,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],

          // Personal note callout
          if (bookmark.note.isNotEmpty) ...[
            const SizedBox(height: 9),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
              decoration: BoxDecoration(
                color: p.noteBg,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: p.noteBorder, width: 0.7),
              ),
              child: Text(
                bookmark.note,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(fontSize: 12.5, height: 1.38, color: p.noteText),
              ),
            ),
          ],

          // Tier 3: Ultra-quiet metadata line (GitHub stats + tags)
          if (bookmark.type == 'github_repo' || bookmark.tags.isNotEmpty || bookmark.hasSnapshot) ...[
            const SizedBox(height: 10),
            Wrap(
              spacing: 10,
              runSpacing: 5,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                if (bookmark.type == 'github_repo' && bookmark.githubLanguage != null)
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Container(
                        width: 8,
                        height: 8,
                        decoration: BoxDecoration(
                          color: _parseHexColor(bookmark.githubLanguageColor),
                          shape: BoxShape.circle,
                        ),
                      ),
                      const SizedBox(width: 5),
                      Text(
                        bookmark.githubLanguage!,
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w500,
                          color: p.textSecondary,
                        ),
                      ),
                    ],
                  ),
                if (bookmark.type == 'github_repo' && bookmark.githubStars != null)
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(CupertinoIcons.star_fill, size: 12, color: p.star),
                      const SizedBox(width: 3),
                      Text(
                        _formatStars(bookmark.githubStars!),
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                          color: p.textSecondary,
                        ),
                      ),
                    ],
                  ),
                if (bookmark.type == 'github_repo' && bookmark.githubLicense != null)
                  Text(
                    bookmark.githubLicense!,
                    style: TextStyle(fontSize: 11.5, color: p.textTertiary),
                  ),
                if (bookmark.hasSnapshot && bookmark.snapshotFormat == 'markdown')
                  Text(
                    'README 离线',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w600,
                      color: p.success,
                    ),
                  ),
                for (final tag in bookmark.tags.take(3))
                  GestureDetector(
                    onTap: onTapTag != null ? () => onTapTag!(tag) : null,
                    child: Text(
                      '#$tag',
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w500,
                        color: p.accent,
                      ),
                    ),
                  ),
              ],
            ),
          ],
        ],
      ),
    );

    return cardContent;
  }

  @override
  Widget build(BuildContext context) {
    final p = PrismPalette.of(context);

    return Padding(
      padding: EdgeInsets.symmetric(horizontal: 16, vertical: compact ? 0 : 5),
      child: CupertinoContextMenu(
        enableHapticFeedback: true,
        actions: [
          CupertinoContextMenuAction(
            trailingIcon: bookmark.isUnread ? CupertinoIcons.checkmark_circle : CupertinoIcons.tray,
            onPressed: () {
              Navigator.of(context, rootNavigator: true).pop();
              onToggleRead();
            },
            child: Text(bookmark.isUnread ? '标为已读' : '放回稍后读'),
          ),
          CupertinoContextMenuAction(
            trailingIcon: bookmark.isStarred ? CupertinoIcons.star_slash : CupertinoIcons.star,
            onPressed: () {
              Navigator.of(context, rootNavigator: true).pop();
              onToggleStar();
            },
            child: Text(bookmark.isStarred ? '取消星标' : '加星标'),
          ),
          CupertinoContextMenuAction(
            trailingIcon: CupertinoIcons.doc_on_doc,
            onPressed: () {
              Navigator.of(context, rootNavigator: true).pop();
              Clipboard.setData(ClipboardData(text: bookmark.url));
              onCopyUrl?.call();
            },
            child: const Text('复制链接'),
          ),
          CupertinoContextMenuAction(
            isDestructiveAction: true,
            trailingIcon: CupertinoIcons.trash,
            onPressed: () {
              Navigator.of(context, rootNavigator: true).pop();
              onDelete();
            },
            child: const Text('删除'),
          ),
        ],
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: () {
            HapticFeedback.selectionClick();
            onTap();
          },
          child: compact ? _buildCompactRow(p) : _buildCardSurface(context, p),
        ),
      ),
    );
  }
}

/// Compact multi-column mini-card tile (2 columns on iPhone, 3+ on wider screens).
class BookmarkGridTile extends StatelessWidget {
  const BookmarkGridTile({
    super.key,
    required this.bookmark,
    required this.onTap,
    required this.onToggleStar,
    required this.onToggleRead,
    required this.onDelete,
    this.onCopyUrl,
    this.isSelected = false,
  });

  final Bookmark bookmark;
  final VoidCallback onTap;
  final VoidCallback onToggleStar;
  final VoidCallback onToggleRead;
  final VoidCallback onDelete;
  final VoidCallback? onCopyUrl;
  final bool isSelected;

  Widget _buildIcon(PrismPalette p) {
    if (bookmark.isGitHub) {
      return Container(
        width: 30,
        height: 30,
        decoration: BoxDecoration(
          color: p.isDark ? const Color(0xFF2B3040) : const Color(0xFF18181B),
          borderRadius: BorderRadius.circular(9),
        ),
        alignment: Alignment.center,
        child: Icon(
          bookmark.type == 'github_code'
              ? CupertinoIcons.chevron_left_slash_chevron_right
              : bookmark.type == 'github_issue'
                  ? CupertinoIcons.smallcircle_circle
                  : CupertinoIcons.cube_box,
          size: 16,
          color: CupertinoColors.white,
        ),
      );
    }

    final letter = bookmark.domain.isNotEmpty ? bookmark.domain[0].toUpperCase() : '•';
    final fallback = Container(
      width: 30,
      height: 30,
      decoration: BoxDecoration(
        color: p.accentSoft,
        borderRadius: BorderRadius.circular(9),
      ),
      alignment: Alignment.center,
      child: Text(
        letter,
        style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: p.accent),
      ),
    );

    if (bookmark.faviconUrl != null && bookmark.faviconUrl!.startsWith('http')) {
      return ClipRRect(
        borderRadius: BorderRadius.circular(8),
        child: Image.network(
          bookmark.faviconUrl!,
          width: 30,
          height: 30,
          fit: BoxFit.cover,
          errorBuilder: (_, _, _) => fallback,
        ),
      );
    }
    return fallback;
  }

  @override
  Widget build(BuildContext context) {
    final p = PrismPalette.of(context);
    final bottomLabel = bookmark.isGitHub
        ? [
            if (bookmark.githubLanguage != null) bookmark.githubLanguage!,
            if (bookmark.githubStars != null) '★ ${_formatStars(bookmark.githubStars!)}',
          ].join(' · ')
        : bookmark.domain;

    return CupertinoContextMenu(
      enableHapticFeedback: true,
      actions: [
        CupertinoContextMenuAction(
          trailingIcon: bookmark.isUnread ? CupertinoIcons.checkmark_circle : CupertinoIcons.tray,
          onPressed: () {
            Navigator.of(context, rootNavigator: true).pop();
            onToggleRead();
          },
          child: Text(bookmark.isUnread ? '标为已读' : '放回稍后读'),
        ),
        CupertinoContextMenuAction(
          trailingIcon: bookmark.isStarred ? CupertinoIcons.star_slash : CupertinoIcons.star,
          onPressed: () {
            Navigator.of(context, rootNavigator: true).pop();
            onToggleStar();
          },
          child: Text(bookmark.isStarred ? '取消星标' : '加星标'),
        ),
        CupertinoContextMenuAction(
          trailingIcon: CupertinoIcons.doc_on_doc,
          onPressed: () {
            Navigator.of(context, rootNavigator: true).pop();
            Clipboard.setData(ClipboardData(text: bookmark.url));
            onCopyUrl?.call();
          },
          child: const Text('复制链接'),
        ),
        CupertinoContextMenuAction(
          isDestructiveAction: true,
          trailingIcon: CupertinoIcons.trash,
          onPressed: () {
            Navigator.of(context, rootNavigator: true).pop();
            onDelete();
          },
          child: const Text('删除'),
        ),
      ],
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: () {
          HapticFeedback.selectionClick();
          onTap();
        },
        child: Container(
          padding: const EdgeInsets.all(13),
          decoration: BoxDecoration(
            color: p.surface,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(
              color: isSelected ? p.accent : p.border,
              width: isSelected ? 1.4 : 0.7,
            ),
            boxShadow: [
              BoxShadow(
                color: p.shadow,
                blurRadius: 10,
                offset: const Offset(0, 3),
              ),
            ],
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Top row: icon + tiny indicators
              Row(
                children: [
                  _buildIcon(p),
                  const Spacer(),
                  if (bookmark.githubArchived)
                    Container(
                      margin: const EdgeInsets.only(right: 4),
                      padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1.5),
                      decoration: BoxDecoration(
                        color: p.warningBg,
                        borderRadius: BorderRadius.circular(5),
                      ),
                      child: Text(
                        '归档',
                        style: TextStyle(
                          fontSize: 9.5,
                          fontWeight: FontWeight.w700,
                          color: p.warningText,
                        ),
                      ),
                    ),
                  if (bookmark.hasSnapshot)
                    Padding(
                      padding: const EdgeInsets.only(right: 4),
                      child: Icon(
                        CupertinoIcons.bolt_horizontal_circle_fill,
                        size: 13,
                        color: p.success.withValues(alpha: 0.9),
                      ),
                    ),
                  if (bookmark.isStarred)
                    Padding(
                      padding: const EdgeInsets.only(right: 4),
                      child: Icon(CupertinoIcons.star_fill, size: 13, color: p.star),
                    ),
                  if (bookmark.isUnread)
                    Container(
                      width: 6,
                      height: 6,
                      decoration: BoxDecoration(color: p.accent, shape: BoxShape.circle),
                    ),
                ],
              ),
              const SizedBox(height: 11),

              // Title
              Text(
                bookmark.title.isNotEmpty ? bookmark.title : bookmark.url,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w600,
                  height: 1.28,
                  letterSpacing: -0.25,
                  color: p.textPrimary,
                ),
              ),
              if (bookmark.description.isNotEmpty) ...[
                const SizedBox(height: 4),
                Text(
                  bookmark.description,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 11.5,
                    height: 1.35,
                    color: p.textSecondary,
                  ),
                ),
              ],

              const Spacer(),
              const SizedBox(height: 6),

              // Footer: quiet domain / GitHub stats
              Row(
                children: [
                  if (bookmark.type == 'github_repo' && bookmark.githubLanguage != null) ...[
                    Container(
                      width: 7,
                      height: 7,
                      decoration: BoxDecoration(
                        color: _parseHexColor(bookmark.githubLanguageColor),
                        shape: BoxShape.circle,
                      ),
                    ),
                    const SizedBox(width: 4),
                  ],
                  Expanded(
                    child: Text(
                      bottomLabel.isNotEmpty ? bottomLabel : bookmark.domain,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w500,
                        color: p.textTertiary,
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
