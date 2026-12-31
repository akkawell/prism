import 'package:flutter/cupertino.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../data/local_database.dart';
import '../../models/bookmark.dart';
import '../../services/api_service.dart';
import '../theme/prism_theme.dart';
import '../widgets/prism_toast.dart';

enum _ReaderPaper { light, sepia, dark }

class ReaderPane extends StatefulWidget {
  const ReaderPane({
    super.key,
    required this.bookmark,
    required this.db,
    required this.api,
    required this.onUpdated,
    this.showNavBar = true,
  });

  final Bookmark bookmark;
  final LocalDatabase db;
  final ApiService api;
  final void Function(Bookmark updated) onUpdated;
  final bool showNavBar;

  @override
  State<ReaderPane> createState() => _ReaderPaneState();
}

class _ReaderPaneState extends State<ReaderPane> {
  SnapshotData? _snapshot;
  bool _loading = false;
  String? _error;
  double _fontSize = 16;
  _ReaderPaper? _paperOverride;

  @override
  void initState() {
    super.initState();
    _loadSnapshot();
  }

  @override
  void didUpdateWidget(covariant ReaderPane oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.bookmark.id != widget.bookmark.id) {
      _loadSnapshot();
    }
  }

  Future<void> _loadSnapshot({bool forceRemote = false}) async {
    setState(() => _error = null);

    if (!forceRemote) {
      final cached = widget.db.getCachedSnapshot(widget.bookmark.id);
      if (cached != null) {
        setState(() {
          _snapshot = cached;
          _loading = false;
        });
        return;
      }
    }

    if (!widget.bookmark.hasSnapshot && !forceRemote) {
      setState(() {
        _snapshot = null;
        _loading = false;
      });
      return;
    }

    setState(() => _loading = true);
    try {
      if (forceRemote) {
        final refreshed = await widget.api.refreshBookmark(widget.bookmark.id);
        widget.onUpdated(refreshed);
      }
      final res = await widget.api.fetchSnapshot(widget.bookmark.id);
      final format = res['format'] as String? ?? 'html';
      final content = res['content'] as String? ?? '';
      widget.db.saveCachedSnapshot(widget.bookmark.id, format, content);
      if (mounted) {
        setState(() {
          _snapshot = SnapshotData(
            bookmarkId: widget.bookmark.id,
            format: format,
            content: content,
            updatedAt: DateTime.now().millisecondsSinceEpoch,
          );
        });
        if (forceRemote) PrismToast.show(context, '已更新离线快照', icon: CupertinoIcons.checkmark_alt);
      }
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  String _stripHtml(String html) {
    return html
        .replaceAll(RegExp(r'<br\s*/?>', caseSensitive: false), '\n')
        .replaceAll(RegExp(r'</(p|div|h[1-6]|li)>', caseSensitive: false), '\n\n')
        .replaceAll(RegExp(r'<[^>]+>'), '')
        .replaceAll('&nbsp;', ' ')
        .replaceAll('&amp;', '&')
        .replaceAll('&lt;', '<')
        .replaceAll('&gt;', '>')
        .replaceAll('&quot;', '"')
        .replaceAll(RegExp(r'\n{3,}'), '\n\n')
        .trim();
  }

  Future<void> _openExternal(String url) async {
    final uri = Uri.tryParse(url);
    if (uri != null) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  void _showAppearanceSheet() {
    final current = _paperOverride ??
        (PrismPalette.of(context).isDark ? _ReaderPaper.dark : _ReaderPaper.light);
    showCupertinoModalPopup<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheetState) {
          final p = PrismPalette.of(ctx);
          return Container(
            padding: EdgeInsets.fromLTRB(20, 14, 20, MediaQuery.of(ctx).padding.bottom + 24),
            decoration: BoxDecoration(
              color: p.surface,
              borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Center(
                  child: Container(
                    width: 36,
                    height: 4,
                    decoration: BoxDecoration(
                      color: p.border,
                      borderRadius: BorderRadius.circular(999),
                    ),
                  ),
                ),
                const SizedBox(height: 18),
                Text(
                  '阅读外观',
                  style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: p.textPrimary),
                ),
                const SizedBox(height: 14),
                Row(
                  children: [
                    for (final (paper, label, bg, fg) in [
                      (_ReaderPaper.light, '纯白', const Color(0xFFFFFFFF), const Color(0xFF18181B)),
                      (_ReaderPaper.sepia, '暖纸', const Color(0xFFF6EFE2), const Color(0xFF433422)),
                      (_ReaderPaper.dark, '深空', const Color(0xFF111218), const Color(0xFFE5E7EB)),
                    ]) ...[
                      Expanded(
                        child: GestureDetector(
                          onTap: () {
                            setState(() => _paperOverride = paper);
                            setSheetState(() {});
                          },
                          child: Container(
                            height: 46,
                            margin: const EdgeInsets.symmetric(horizontal: 4),
                            decoration: BoxDecoration(
                              color: bg,
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(
                                color: current == paper ? p.accent : p.border,
                                width: current == paper ? 1.8 : 0.8,
                              ),
                            ),
                            alignment: Alignment.center,
                            child: Text(
                              label,
                              style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: fg),
                            ),
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
                const SizedBox(height: 18),
                Row(
                  children: [
                    Text('字号', style: TextStyle(fontSize: 13.5, color: p.textSecondary)),
                    const Spacer(),
                    CupertinoButton(
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                      color: p.surfaceSecondary,
                      borderRadius: BorderRadius.circular(10),
                      onPressed: () {
                        setState(() => _fontSize = (_fontSize - 1).clamp(13, 22));
                        setSheetState(() {});
                      },
                      child: Text('A−', style: TextStyle(fontSize: 14, color: p.textPrimary)),
                    ),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 14),
                      child: Text(
                        '${_fontSize.toInt()}',
                        style: TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w600,
                          color: p.textPrimary,
                        ),
                      ),
                    ),
                    CupertinoButton(
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                      color: p.surfaceSecondary,
                      borderRadius: BorderRadius.circular(10),
                      onPressed: () {
                        setState(() => _fontSize = (_fontSize + 1).clamp(13, 22));
                        setSheetState(() {});
                      },
                      child: Text('A+', style: TextStyle(fontSize: 15, color: p.textPrimary)),
                    ),
                  ],
                ),
                const SizedBox(height: 14),
                CupertinoButton(
                  color: p.surfaceSecondary,
                  borderRadius: BorderRadius.circular(12),
                  onPressed: () {
                    Navigator.pop(ctx);
                    _loadSnapshot(forceRemote: true);
                  },
                  child: Text(
                    '重新抓取云端快照',
                    style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: p.textPrimary),
                  ),
                ),
              ],
            ),
          );
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = PrismPalette.of(context);
    final paper = _paperOverride ?? (p.isDark ? _ReaderPaper.dark : _ReaderPaper.light);

    final (bgColor, fgColor, mutedColor, codeBgColor, codeFgColor, quoteBorder) = switch (paper) {
      _ReaderPaper.light => (
          const Color(0xFFFFFFFF),
          const Color(0xFF18181B),
          const Color(0xFF71717A),
          const Color(0xFF0F111A),
          const Color(0xFFE6EDF3),
          const Color(0xFFE4E4E7),
        ),
      _ReaderPaper.sepia => (
          const Color(0xFFF6EFE2),
          const Color(0xFF3A2D1F),
          const Color(0xFF7B6955),
          const Color(0xFF2B231A),
          const Color(0xFFF2E6D0),
          const Color(0xFFDCCBB2),
        ),
      _ReaderPaper.dark => (
          const Color(0xFF0E1016),
          const Color(0xFFE5E7EB),
          const Color(0xFF8B92A5),
          const Color(0xFF171A24),
          const Color(0xFFE6EDF3),
          const Color(0xFF2D3345),
        ),
    };

    final body = Container(
      color: bgColor,
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 740),
          child: ListView(
            padding: EdgeInsets.fromLTRB(
              22,
              widget.showNavBar ? MediaQuery.of(context).padding.top + 60 : 24,
              22,
              MediaQuery.of(context).padding.bottom + 48,
            ),
            children: [
              // Source eyebrow
              Row(
                children: [
                  Text(
                    widget.bookmark.domain,
                    style: TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w600,
                      color: p.accent,
                    ),
                  ),
                  if (widget.bookmark.hasSnapshot) ...[
                    const SizedBox(width: 8),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(
                        color: p.successSoft,
                        borderRadius: BorderRadius.circular(5),
                      ),
                      child: Text(
                        widget.bookmark.snapshotFormat == 'markdown' ? 'README 离线' : '正文离线',
                        style: TextStyle(
                          fontSize: 10.5,
                          fontWeight: FontWeight.w600,
                          color: p.success,
                        ),
                      ),
                    ),
                  ],
                ],
              ),
              const SizedBox(height: 10),

              // Article Title
              Text(
                widget.bookmark.title.isNotEmpty ? widget.bookmark.title : widget.bookmark.url,
                style: TextStyle(
                  fontSize: 26,
                  fontWeight: FontWeight.w700,
                  height: 1.24,
                  letterSpacing: -0.7,
                  color: fgColor,
                ),
              ),
              const SizedBox(height: 8),

              // URL subtitle
              GestureDetector(
                onTap: () => _openExternal(widget.bookmark.url),
                child: Text(
                  widget.bookmark.url,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 12.5, color: mutedColor),
                ),
              ),

              if (widget.bookmark.note.isNotEmpty) ...[
                const SizedBox(height: 16),
                Container(
                  padding: const EdgeInsets.all(13),
                  decoration: BoxDecoration(
                    color: p.noteBg,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: p.noteBorder, width: 0.7),
                  ),
                  child: Text(
                    widget.bookmark.note,
                    style: TextStyle(fontSize: 13.5, height: 1.5, color: p.noteText),
                  ),
                ),
              ],

              Padding(
                padding: const EdgeInsets.symmetric(vertical: 22),
                child: Container(height: 0.6, color: quoteBorder),
              ),

              if (_loading)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 48),
                  child: Center(child: CupertinoActivityIndicator(radius: 12)),
                )
              else if (_snapshot != null)
                if (_snapshot!.format == 'markdown')
                  MarkdownBody(
                    data: _snapshot!.content,
                    selectable: true,
                    onTapLink: (_, href, _) {
                      if (href != null) _openExternal(href);
                    },
                    styleSheet: MarkdownStyleSheet(
                      h1: TextStyle(
                        fontSize: _fontSize * 1.45,
                        fontWeight: FontWeight.w700,
                        color: fgColor,
                        height: 1.3,
                      ),
                      h2: TextStyle(
                        fontSize: _fontSize * 1.25,
                        fontWeight: FontWeight.w700,
                        color: fgColor,
                        height: 1.35,
                      ),
                      h3: TextStyle(
                        fontSize: _fontSize * 1.1,
                        fontWeight: FontWeight.w600,
                        color: fgColor,
                      ),
                      p: TextStyle(
                        fontSize: _fontSize,
                        height: 1.72,
                        color: fgColor,
                        letterSpacing: -0.1,
                      ),
                      listBullet: TextStyle(fontSize: _fontSize, color: mutedColor),
                      a: TextStyle(color: p.accent, decoration: TextDecoration.underline),
                      code: TextStyle(
                        fontFamily: 'Menlo',
                        fontSize: _fontSize - 2,
                        color: codeFgColor,
                        backgroundColor: codeBgColor,
                      ),
                      codeblockPadding: const EdgeInsets.all(14),
                      codeblockDecoration: BoxDecoration(
                        color: codeBgColor,
                        borderRadius: BorderRadius.circular(12),
                      ),
                      blockquote: TextStyle(color: mutedColor, fontSize: _fontSize * 0.96, height: 1.65),
                      blockquoteDecoration: BoxDecoration(
                        border: Border(left: BorderSide(color: quoteBorder, width: 3)),
                      ),
                    ),
                  )
                else
                  Text(
                    _stripHtml(_snapshot!.content),
                    style: TextStyle(
                      fontSize: _fontSize,
                      height: 1.82,
                      letterSpacing: -0.1,
                      color: fgColor,
                    ),
                  )
              else
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 36),
                  child: Column(
                    children: [
                      Icon(CupertinoIcons.doc_text, size: 38, color: mutedColor.withValues(alpha: 0.5)),
                      const SizedBox(height: 12),
                      Text(
                        _error ?? '暂无离线快照，可点击下方按钮从云端抓取',
                        textAlign: TextAlign.center,
                        style: TextStyle(fontSize: 14, color: mutedColor),
                      ),
                      const SizedBox(height: 18),
                      CupertinoButton.filled(
                        borderRadius: BorderRadius.circular(12),
                        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 10),
                        onPressed: () => _loadSnapshot(forceRemote: true),
                        child: const Text('抓取离线快照', style: TextStyle(fontSize: 14)),
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ),
    );

    if (!widget.showNavBar) {
      return Column(
        children: [
          Container(
            height: 48,
            padding: const EdgeInsets.symmetric(horizontal: 14),
            decoration: BoxDecoration(
              color: bgColor,
              border: Border(bottom: BorderSide(color: quoteBorder, width: 0.6)),
            ),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
                CupertinoButton(
                  padding: const EdgeInsets.symmetric(horizontal: 10),
                  onPressed: _showAppearanceSheet,
                  child: Icon(CupertinoIcons.textformat, size: 19, color: mutedColor),
                ),
                CupertinoButton(
                  padding: const EdgeInsets.symmetric(horizontal: 10),
                  onPressed: () => _openExternal(widget.bookmark.url),
                  child: Icon(CupertinoIcons.compass, size: 19, color: mutedColor),
                ),
              ],
            ),
          ),
          Expanded(child: body),
        ],
      );
    }

    return CupertinoPageScaffold(
      backgroundColor: bgColor,
      navigationBar: CupertinoNavigationBar(
        backgroundColor: bgColor.withValues(alpha: 0.88),
        border: Border(bottom: BorderSide(color: quoteBorder, width: 0.5)),
        middle: Text(
          widget.bookmark.snapshotFormat == 'markdown' ? 'README' : '阅读模式',
          style: TextStyle(color: fgColor, fontSize: 16, fontWeight: FontWeight.w600),
        ),
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            CupertinoButton(
              padding: const EdgeInsets.only(right: 10),
              onPressed: _showAppearanceSheet,
              child: Icon(CupertinoIcons.textformat, size: 20, color: fgColor),
            ),
            CupertinoButton(
              padding: EdgeInsets.zero,
              onPressed: () => _openExternal(widget.bookmark.url),
              child: Icon(CupertinoIcons.compass, size: 21, color: fgColor),
            ),
          ],
        ),
      ),
      child: body,
    );
  }
}
