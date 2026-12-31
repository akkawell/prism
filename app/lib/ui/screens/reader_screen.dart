import 'package:flutter/material.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../data/local_database.dart';
import '../../models/bookmark.dart';
import '../../services/api_service.dart';

class ReaderPane extends StatefulWidget {
  const ReaderPane({
    super.key,
    required this.bookmark,
    required this.db,
    required this.api,
    required this.onUpdated,
    this.showAppBar = true,
  });

  final Bookmark bookmark;
  final LocalDatabase db;
  final ApiService api;
  final void Function(Bookmark updated) onUpdated;
  final bool showAppBar;

  @override
  State<ReaderPane> createState() => _ReaderPaneState();
}

class _ReaderPaneState extends State<ReaderPane> {
  SnapshotData? _snapshot;
  bool _loading = false;
  String? _error;
  double _fontSize = 15;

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
    setState(() {
      _error = null;
    });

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

  @override
  Widget build(BuildContext context) {
    final content = ListView(
      padding: const EdgeInsets.all(20),
      children: [
        Text(
          widget.bookmark.title.isNotEmpty ? widget.bookmark.title : widget.bookmark.url,
          style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.bold),
        ),
        const SizedBox(height: 6),
        SelectableText(
          widget.bookmark.url,
          style: const TextStyle(fontSize: 12, color: Colors.blueGrey),
        ),
        if (widget.bookmark.note.isNotEmpty) ...[
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: const Color(0xFFFFFBEB),
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: const Color(0xFFFDE68A)),
            ),
            child: Text(widget.bookmark.note, style: const TextStyle(fontSize: 13)),
          ),
        ],
        const Divider(height: 28),
        if (_loading)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 40),
            child: Center(child: CircularProgressIndicator()),
          )
        else if (_snapshot != null)
          if (_snapshot!.format == 'markdown')
            MarkdownBody(
              data: _snapshot!.content,
              selectable: true,
              onTapLink: (_, href, _) {
                if (href != null) _openExternal(href);
              },
              styleSheet: MarkdownStyleSheet.fromTheme(Theme.of(context)).copyWith(
                p: TextStyle(fontSize: _fontSize, height: 1.65),
                code: TextStyle(
                  fontFamily: 'monospace',
                  fontSize: _fontSize - 1.5,
                  backgroundColor: const Color(0xFFF1F5F9),
                ),
                codeblockDecoration: BoxDecoration(
                  color: const Color(0xFF0F172A),
                  borderRadius: BorderRadius.circular(10),
                ),
              ),
            )
          else
            SelectableText(
              _stripHtml(_snapshot!.content),
              style: TextStyle(fontSize: _fontSize, height: 1.75),
            )
        else
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 32),
            child: Column(
              children: [
                Text(
                  _error ?? '暂无离线快照，点击下方按钮从云端拉取。',
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: Colors.blueGrey),
                ),
                const SizedBox(height: 14),
                FilledButton.icon(
                  onPressed: () => _loadSnapshot(forceRemote: true),
                  icon: const Icon(Icons.refresh, size: 18),
                  label: const Text('抓取 / 拉取离线快照'),
                ),
              ],
            ),
          ),
      ],
    );

    if (!widget.showAppBar) {
      return Column(
        children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            decoration: BoxDecoration(
              border: Border(bottom: BorderSide(color: Colors.grey.shade200)),
            ),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
                IconButton(
                  icon: const Icon(Icons.text_decrease, size: 18),
                  onPressed: () => setState(() => _fontSize = (_fontSize - 1).clamp(12, 22)),
                ),
                IconButton(
                  icon: const Icon(Icons.text_increase, size: 18),
                  onPressed: () => setState(() => _fontSize = (_fontSize + 1).clamp(12, 22)),
                ),
                IconButton(
                  icon: const Icon(Icons.refresh, size: 18),
                  onPressed: () => _loadSnapshot(forceRemote: true),
                ),
                IconButton(
                  icon: const Icon(Icons.open_in_new, size: 18),
                  onPressed: () => _openExternal(widget.bookmark.url),
                ),
              ],
            ),
          ),
          Expanded(child: content),
        ],
      );
    }

    return Scaffold(
      appBar: AppBar(
        title: Text(widget.bookmark.snapshotFormat == 'markdown' ? 'README 阅读' : '离线阅读'),
        actions: [
          IconButton(
            icon: const Icon(Icons.text_fields),
            onPressed: () => setState(() => _fontSize = _fontSize >= 19 ? 14 : _fontSize + 2),
          ),
          IconButton(
            icon: const Icon(Icons.refresh),
            onPressed: () => _loadSnapshot(forceRemote: true),
          ),
          IconButton(
            icon: const Icon(Icons.open_in_new),
            onPressed: () => _openExternal(widget.bookmark.url),
          ),
        ],
      ),
      body: content,
    );
  }
}
