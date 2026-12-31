import 'package:flutter/material.dart';

import '../../models/bookmark.dart';

String _formatStars(int n) {
  if (n >= 1000) return '${(n / 1000).toStringAsFixed(n >= 10000 ? 0 : 1)}k';
  return '$n';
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
    this.isSelected = false,
  });

  final Bookmark bookmark;
  final VoidCallback onTap;
  final VoidCallback onToggleStar;
  final VoidCallback onToggleRead;
  final VoidCallback onDelete;
  final void Function(String tag)? onTapTag;
  final bool isSelected;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;

    return Card(
      elevation: 0,
      margin: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: BorderSide(
          color: isSelected
              ? theme.colorScheme.primary
              : (isDark ? Colors.white12 : const Color(0xFFE2E8F0)),
          width: isSelected ? 1.5 : 1,
        ),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Top metadata badge row
              Wrap(
                spacing: 6,
                runSpacing: 4,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  if (bookmark.isGitHub)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                      decoration: BoxDecoration(
                        color: const Color(0xFF0F172A),
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: Text(
                        bookmark.type == 'github_repo'
                            ? 'GitHub'
                            : bookmark.type == 'github_code'
                                ? 'Code'
                                : bookmark.type == 'github_issue'
                                    ? (bookmark.githubKind == 'pr' ? 'PR' : 'Issue')
                                    : 'Gist',
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 10.5,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    )
                  else
                    Text(
                      bookmark.domain,
                      style: theme.textTheme.labelSmall?.copyWith(
                        color: Colors.blueGrey,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  if (bookmark.githubArchived)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(
                        color: const Color(0xFFFEF3C7),
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: const Text(
                        'Archived',
                        style: TextStyle(
                          color: Color(0xFF92400E),
                          fontSize: 10.5,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  if (bookmark.type == 'github_code' && bookmark.githubStartLine != null)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(
                        color: const Color(0xFFDBEAFE),
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: Text(
                        bookmark.githubEndLine != null &&
                                bookmark.githubEndLine != bookmark.githubStartLine
                            ? '#L${bookmark.githubStartLine}-L${bookmark.githubEndLine}'
                            : '#L${bookmark.githubStartLine}',
                        style: const TextStyle(
                          color: Color(0xFF1D4ED8),
                          fontSize: 10.5,
                          fontFamily: 'monospace',
                        ),
                      ),
                    ),
                  if (bookmark.hasSnapshot)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(
                        color: const Color(0xFFDCFCE7),
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: Text(
                        bookmark.snapshotFormat == 'markdown' ? 'README 离线' : '正文离线',
                        style: const TextStyle(
                          color: Color(0xFF166534),
                          fontSize: 10.5,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 8),

              // Title
              Text(
                bookmark.title.isNotEmpty ? bookmark.title : bookmark.url,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: theme.textTheme.titleSmall?.copyWith(
                  fontWeight: FontWeight.w700,
                  height: 1.35,
                ),
              ),

              if (bookmark.description.isNotEmpty) ...[
                const SizedBox(height: 4),
                Text(
                  bookmark.description,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: isDark ? Colors.white70 : const Color(0xFF475569),
                    height: 1.45,
                  ),
                ),
              ],

              // GitHub Code / Gist preview
              if ((bookmark.type == 'github_code' || bookmark.type == 'github_gist') &&
                  bookmark.githubSnippet != null &&
                  bookmark.githubSnippet!.isNotEmpty) ...[
                const SizedBox(height: 8),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: const Color(0xFF0F172A),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(
                    bookmark.githubSnippet!,
                    maxLines: 6,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      color: Color(0xFFE2E8F0),
                      fontFamily: 'monospace',
                      fontSize: 11.5,
                      height: 1.45,
                    ),
                  ),
                ),
              ],

              // GitHub Repo stats line
              if (bookmark.type == 'github_repo') ...[
                const SizedBox(height: 8),
                Wrap(
                  spacing: 12,
                  runSpacing: 4,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    if (bookmark.githubLanguage != null)
                      Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Container(
                            width: 9,
                            height: 9,
                            decoration: BoxDecoration(
                              color: _parseHexColor(bookmark.githubLanguageColor),
                              shape: BoxShape.circle,
                            ),
                          ),
                          const SizedBox(width: 5),
                          Text(
                            bookmark.githubLanguage!,
                            style: theme.textTheme.labelSmall?.copyWith(fontWeight: FontWeight.w600),
                          ),
                        ],
                      ),
                    if (bookmark.githubStars != null)
                      Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Icon(Icons.star_rounded, size: 15, color: Color(0xFFF59E0B)),
                          const SizedBox(width: 3),
                          Text(
                            _formatStars(bookmark.githubStars!),
                            style: theme.textTheme.labelSmall?.copyWith(fontWeight: FontWeight.w600),
                          ),
                        ],
                      ),
                    if (bookmark.githubLicense != null)
                      Text(
                        bookmark.githubLicense!,
                        style: theme.textTheme.labelSmall?.copyWith(color: Colors.blueGrey),
                      ),
                  ],
                ),
              ],

              if (bookmark.note.isNotEmpty) ...[
                const SizedBox(height: 8),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  decoration: BoxDecoration(
                    color: const Color(0xFFFFFBEB),
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: const Color(0xFFFDE68A)),
                  ),
                  child: Text(
                    bookmark.note,
                    style: const TextStyle(fontSize: 12, color: Color(0xFF78350F)),
                  ),
                ),
              ],

              if (bookmark.tags.isNotEmpty) ...[
                const SizedBox(height: 8),
                Wrap(
                  spacing: 6,
                  runSpacing: 4,
                  children: bookmark.tags
                      .map(
                        (tag) => InkWell(
                          onTap: onTapTag != null ? () => onTapTag!(tag) : null,
                          borderRadius: BorderRadius.circular(999),
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                            decoration: BoxDecoration(
                              color: isDark ? Colors.white10 : const Color(0xFFF1F5F9),
                              borderRadius: BorderRadius.circular(999),
                            ),
                            child: Text('#$tag', style: const TextStyle(fontSize: 11)),
                          ),
                        ),
                      )
                      .toList(),
                ),
              ],

              const SizedBox(height: 6),
              Row(
                mainAxisAlignment: MainAxisAlignment.end,
                children: [
                  IconButton(
                    icon: Icon(
                      bookmark.isUnread ? Icons.check_circle_outline : Icons.check_circle,
                      size: 18,
                      color: bookmark.isUnread ? Colors.blueGrey : Colors.green,
                    ),
                    tooltip: bookmark.isUnread ? '标为已读' : '放回稍后读',
                    onPressed: onToggleRead,
                    visualDensity: VisualDensity.compact,
                  ),
                  IconButton(
                    icon: Icon(
                      bookmark.isStarred ? Icons.star_rounded : Icons.star_outline_rounded,
                      size: 20,
                      color: bookmark.isStarred ? const Color(0xFFF59E0B) : Colors.blueGrey,
                    ),
                    tooltip: '星标',
                    onPressed: onToggleStar,
                    visualDensity: VisualDensity.compact,
                  ),
                  IconButton(
                    icon: const Icon(Icons.delete_outline, size: 18, color: Colors.blueGrey),
                    tooltip: '删除',
                    onPressed: onDelete,
                    visualDensity: VisualDensity.compact,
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
