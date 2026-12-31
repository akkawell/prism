import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/url_utils.dart';
import '../../data/local_database.dart';
import '../../models/bookmark.dart';
import '../../services/api_service.dart';
import '../../services/auth_service.dart';
import '../../services/share_channel.dart';
import '../../services/sync_service.dart';
import '../widgets/bookmark_card.dart';
import 'reader_screen.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({
    super.key,
    required this.user,
    required this.db,
    required this.api,
    required this.auth,
    required this.sync,
    required this.onSignedOut,
  });

  final UserProfile user;
  final LocalDatabase db;
  final ApiService api;
  final AuthService auth;
  final SyncService sync;
  final VoidCallback onSignedOut;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> with WidgetsBindingObserver {
  String _view = 'all';
  String _query = '';
  String? _selectedCollection;
  String? _selectedTag;
  String? _selectedLang;
  String _sort = 'created';

  List<Bookmark> _bookmarks = const [];
  List<CollectionItem> _collections = const [];
  List<LanguageFacet> _languages = const [];
  Bookmark? _selectedBookmark;
  bool _syncing = false;
  String? _clipboardUrl;

  final _searchCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _reloadLocal();
    _initShareAndSync();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _searchCtrl.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _checkClipboard();
      _triggerSync();
    }
  }

  Future<void> _initShareAndSync() async {
    ShareChannel.listen((shared) => _showQuickSaveSheet(prefill: shared));
    final initial = await ShareChannel.getInitialSharedText();
    if (initial != null && mounted) {
      _showQuickSaveSheet(prefill: initial);
    }
    _checkClipboard();
    _triggerSync();
  }

  Future<void> _checkClipboard() async {
    try {
      final data = await Clipboard.getData(Clipboard.kTextPlain);
      final text = data?.text ?? '';
      final url = extractUrlFromInput(text);
      if (url != null && url != _clipboardUrl && mounted) {
        setState(() => _clipboardUrl = url);
      }
    } catch (_) {}
  }

  void _reloadLocal() {
    setState(() {
      _bookmarks = widget.db.queryBookmarks(
        view: _view,
        query: _query,
        collectionId: _selectedCollection,
        tag: _selectedTag,
        githubLanguage: _view == 'github' ? _selectedLang : null,
        sort: _view == 'github' ? _sort : 'created',
      );
      _collections = widget.db.listCollections();
      _languages = widget.db.getGitHubLanguages();
    });
  }

  Future<void> _triggerSync() async {
    if (_syncing) return;
    setState(() => _syncing = true);
    await widget.sync.syncNow(onDataUpdated: () {
      if (mounted) _reloadLocal();
    });
    if (mounted) setState(() => _syncing = false);
  }

  void _showQuickSaveSheet({String? prefill}) {
    final inputCtrl = TextEditingController(text: prefill ?? '');
    final tagsCtrl = TextEditingController();
    final noteCtrl = TextEditingController();

    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (ctx) => Padding(
        padding: EdgeInsets.only(
          left: 20,
          right: 20,
          top: 8,
          bottom: MediaQuery.of(ctx).viewInsets.bottom + 24,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text('随手收藏', style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
            const SizedBox(height: 12),
            TextField(
              controller: inputCtrl,
              autofocus: true,
              maxLines: 2,
              decoration: const InputDecoration(
                hintText: '粘贴网址或微信/小红书/GitHub 混合分享口令',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: tagsCtrl,
              decoration: const InputDecoration(
                hintText: '标签（空格或逗号分隔）',
                border: OutlineInputBorder(),
                isDense: true,
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: noteCtrl,
              decoration: const InputDecoration(
                hintText: '个人备注（可选）',
                border: OutlineInputBorder(),
                isDense: true,
              ),
            ),
            const SizedBox(height: 14),
            FilledButton(
              onPressed: () {
                try {
                  final tags = tagsCtrl.text
                      .split(RegExp(r'[,，\s]+'))
                      .where((s) => s.trim().isNotEmpty)
                      .toList();
                  widget.db.saveQuickBookmark(
                    rawInput: inputCtrl.text,
                    note: noteCtrl.text,
                    tags: tags,
                    collectionId: _selectedCollection,
                  );
                  Navigator.pop(ctx);
                  setState(() => _clipboardUrl = null);
                  _reloadLocal();
                  _triggerSync();
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(content: Text('已保存到本地队列，正在同步云端')),
                  );
                } catch (e) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(content: Text(e.toString())),
                  );
                }
              },
              child: const Text('立即收藏'),
            ),
          ],
        ),
      ),
    );
  }

  void _showSettingsSheet() {
    final ghCtrl = TextEditingController();
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (ctx) => Padding(
        padding: const EdgeInsets.fromLTRB(20, 4, 20, 28),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              widget.user.displayName,
              style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
            ),
            Text(
              '${widget.user.email ?? '未绑定邮箱'} · ${widget.api.baseUrl}',
              style: const TextStyle(fontSize: 12, color: Colors.blueGrey),
            ),
            const Divider(height: 24),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: ghCtrl,
                    decoration: const InputDecoration(
                      hintText: '导入 GitHub Stars 用户名',
                      isDense: true,
                      border: OutlineInputBorder(),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                FilledButton(
                  onPressed: () async {
                    final u = ghCtrl.text.trim();
                    if (u.isEmpty) return;
                    try {
                      final res = await widget.api.importGitHubStars(u);
                      if (ctx.mounted) Navigator.pop(ctx);
                      _triggerSync();
                      if (mounted) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(content: Text('已导入 ${res['imported']} 个 Star 仓库')),
                        );
                      }
                    } catch (e) {
                      if (mounted) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(content: Text('导入失败：$e')),
                        );
                      }
                    }
                  },
                  child: const Text('导入'),
                ),
              ],
            ),
            const SizedBox(height: 16),
            OutlinedButton.icon(
              onPressed: () async {
                Navigator.pop(ctx);
                await widget.auth.signOut();
                widget.db.clearAllUserData();
                widget.onSignedOut();
              },
              icon: const Icon(Icons.logout, color: Colors.redAccent),
              label: const Text('退出登录', style: TextStyle(color: Colors.redAccent)),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildSidebar() {
    final views = [
      ('unread', '稍后读', Icons.inbox_rounded),
      ('all', '全部书签', Icons.layers_rounded),
      ('starred', '星标常用', Icons.star_rounded),
      ('github', 'GitHub 开源库', Icons.code_rounded),
      ('untagged', '待整理', Icons.label_outline_rounded),
    ];

    return Container(
      width: 220,
      decoration: BoxDecoration(
        color: Colors.white,
        border: Border(right: BorderSide(color: Colors.grey.shade200)),
      ),
      child: Column(
        children: [
          const Padding(
            padding: EdgeInsets.fromLTRB(16, 18, 16, 12),
            child: Row(
              children: [
                Icon(Icons.bookmark_rounded, color: Color(0xFF0F172A)),
                SizedBox(width: 8),
                Text('Prism', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
              ],
            ),
          ),
          Expanded(
            child: ListView(
              children: [
                for (final (key, label, icon) in views)
                  ListTile(
                    dense: true,
                    selected: _view == key && _selectedCollection == null && _selectedTag == null,
                    leading: Icon(icon, size: 19),
                    title: Text(label),
                    onTap: () {
                      setState(() {
                        _view = key;
                        _selectedCollection = null;
                        _selectedTag = null;
                        _selectedLang = null;
                      });
                      _reloadLocal();
                    },
                  ),
                if (_collections.isNotEmpty) ...[
                  const Padding(
                    padding: EdgeInsets.fromLTRB(16, 14, 16, 4),
                    child: Text('合集', style: TextStyle(fontSize: 11, color: Colors.blueGrey)),
                  ),
                  for (final col in _collections)
                    ListTile(
                      dense: true,
                      selected: _selectedCollection == col.id,
                      title: Text(col.name),
                      trailing: Text('${col.count}', style: const TextStyle(fontSize: 11)),
                      onTap: () {
                        setState(() {
                          _view = 'all';
                          _selectedTag = null;
                          _selectedCollection = col.id;
                        });
                        _reloadLocal();
                      },
                    ),
                ],
              ],
            ),
          ),
          ListTile(
            dense: true,
            leading: const Icon(Icons.settings_outlined, size: 19),
            title: Text(widget.user.displayName, overflow: TextOverflow.ellipsis),
            onTap: _showSettingsSheet,
          ),
        ],
      ),
    );
  }

  Widget _buildFeed({required bool wide}) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 6),
          child: TextField(
            controller: _searchCtrl,
            decoration: InputDecoration(
              prefixIcon: const Icon(Icons.search, size: 20),
              hintText: '离线秒搜标题、备注、README...',
              isDense: true,
              filled: true,
              fillColor: const Color(0xFFF1F5F9),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(12),
                borderSide: BorderSide.none,
              ),
              suffixIcon: _query.isNotEmpty
                  ? IconButton(
                      icon: const Icon(Icons.clear, size: 18),
                      onPressed: () {
                        _searchCtrl.clear();
                        setState(() => _query = '');
                        _reloadLocal();
                      },
                    )
                  : null,
            ),
            onChanged: (v) {
              setState(() => _query = v);
              _reloadLocal();
            },
          ),
        ),
        if (_clipboardUrl != null)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
            child: Material(
              color: const Color(0xFFEFF6FF),
              borderRadius: BorderRadius.circular(10),
              child: ListTile(
                dense: true,
                leading: const Icon(Icons.link_rounded, color: Color(0xFF2563EB)),
                title: const Text('检测到剪贴板新链接', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                subtitle: Text(_clipboardUrl!, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11)),
                trailing: TextButton(
                  onPressed: () => _showQuickSaveSheet(prefill: _clipboardUrl),
                  child: const Text('一键收藏'),
                ),
              ),
            ),
          ),
        if (_view == 'github')
          SizedBox(
            height: 40,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 12),
              children: [
                Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: ChoiceChip(
                    label: const Text('全部', style: TextStyle(fontSize: 12)),
                    selected: _selectedLang == null,
                    onSelected: (_) {
                      setState(() => _selectedLang = null);
                      _reloadLocal();
                    },
                  ),
                ),
                for (final facet in _languages)
                  Padding(
                    padding: const EdgeInsets.only(right: 6),
                    child: ChoiceChip(
                      label: Text('${facet.language} ${facet.count}', style: const TextStyle(fontSize: 12)),
                      selected: _selectedLang == facet.language,
                      onSelected: (_) {
                        setState(() => _selectedLang = facet.language);
                        _reloadLocal();
                      },
                    ),
                  ),
                Padding(
                  padding: const EdgeInsets.only(left: 4),
                  child: ActionChip(
                    avatar: const Icon(Icons.sort, size: 15),
                    label: Text(_sort == 'stars' ? '★ 最多' : '最新收藏', style: const TextStyle(fontSize: 12)),
                    onPressed: () {
                      setState(() => _sort = _sort == 'stars' ? 'created' : 'stars');
                      _reloadLocal();
                    },
                  ),
                ),
              ],
            ),
          ),
        Expanded(
          child: RefreshIndicator(
            onRefresh: _triggerSync,
            child: _bookmarks.isEmpty
                ? ListView(
                    children: const [
                      SizedBox(height: 100),
                      Icon(Icons.bookmark_border_rounded, size: 48, color: Colors.blueGrey),
                      SizedBox(height: 8),
                      Center(
                        child: Text('暂无书签，点右下角 + 随手存', style: TextStyle(color: Colors.blueGrey)),
                      ),
                    ],
                  )
                : ListView.builder(
                    padding: const EdgeInsets.only(bottom: 84, top: 4),
                    itemCount: _bookmarks.length,
                    itemBuilder: (_, idx) {
                      final bm = _bookmarks[idx];
                      return Dismissible(
                        key: ValueKey(bm.id),
                        background: Container(
                          color: Colors.green,
                          alignment: Alignment.centerLeft,
                          padding: const EdgeInsets.only(left: 20),
                          child: const Icon(Icons.check, color: Colors.white),
                        ),
                        secondaryBackground: Container(
                          color: Colors.redAccent,
                          alignment: Alignment.centerRight,
                          padding: const EdgeInsets.only(right: 20),
                          child: const Icon(Icons.delete, color: Colors.white),
                        ),
                        confirmDismiss: (direction) async {
                          if (direction == DismissDirection.startToEnd) {
                            widget.db.updateBookmarkLocal(bm.copyWith(isUnread: !bm.isUnread));
                            _reloadLocal();
                            _triggerSync();
                            return false;
                          }
                          return true;
                        },
                        onDismissed: (_) {
                          widget.db.deleteBookmarkLocal(bm.id);
                          _reloadLocal();
                          _triggerSync();
                        },
                        child: BookmarkCardWidget(
                          bookmark: bm,
                          isSelected: wide && _selectedBookmark?.id == bm.id,
                          onTap: () {
                            if (wide) {
                              setState(() => _selectedBookmark = bm);
                            } else {
                              Navigator.push(
                                context,
                                MaterialPageRoute<void>(
                                  builder: (_) => ReaderPane(
                                    bookmark: bm,
                                    db: widget.db,
                                    api: widget.api,
                                    onUpdated: (u) {
                                      widget.db.updateBookmarkLocal(u);
                                      _reloadLocal();
                                    },
                                  ),
                                ),
                              );
                            }
                          },
                          onToggleStar: () {
                            widget.db.updateBookmarkLocal(bm.copyWith(isStarred: !bm.isStarred));
                            _reloadLocal();
                            _triggerSync();
                          },
                          onToggleRead: () {
                            widget.db.updateBookmarkLocal(bm.copyWith(isUnread: !bm.isUnread));
                            _reloadLocal();
                            _triggerSync();
                          },
                          onDelete: () {
                            widget.db.deleteBookmarkLocal(bm.id);
                            if (_selectedBookmark?.id == bm.id) _selectedBookmark = null;
                            _reloadLocal();
                            _triggerSync();
                          },
                          onTapTag: (t) {
                            setState(() {
                              _view = 'all';
                              _selectedTag = t;
                            });
                            _reloadLocal();
                          },
                        ),
                      );
                    },
                  ),
          ),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final wide = MediaQuery.of(context).size.width >= 760;

    if (wide) {
      return Scaffold(
        body: Row(
          children: [
            _buildSidebar(),
            SizedBox(
              width: 390,
              child: Scaffold(
                appBar: AppBar(
                  title: Text(
                    _view == 'github'
                        ? 'GitHub 开源库'
                        : _view == 'unread'
                            ? '稍后读'
                            : _view == 'starred'
                                ? '星标常用'
                                : '全部书签',
                  ),
                  actions: [
                    IconButton(
                      icon: _syncing
                          ? const SizedBox(
                              width: 16,
                              height: 16,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : const Icon(Icons.sync_rounded),
                      onPressed: _triggerSync,
                    ),
                  ],
                ),
                body: _buildFeed(wide: true),
                floatingActionButton: FloatingActionButton.small(
                  onPressed: _showQuickSaveSheet,
                  child: const Icon(Icons.add),
                ),
              ),
            ),
            Expanded(
              child: Container(
                decoration: BoxDecoration(
                  color: Colors.white,
                  border: Border(left: BorderSide(color: Colors.grey.shade200)),
                ),
                child: _selectedBookmark != null
                    ? ReaderPane(
                        bookmark: _selectedBookmark!,
                        db: widget.db,
                        api: widget.api,
                        showAppBar: false,
                        onUpdated: (u) {
                          widget.db.updateBookmarkLocal(u);
                          setState(() => _selectedBookmark = u);
                          _reloadLocal();
                        },
                      )
                    : const Center(
                        child: Text('选择一条书签以离线阅读或查看 README', style: TextStyle(color: Colors.blueGrey)),
                      ),
              ),
            ),
          ],
        ),
      );
    }

    final tabIndex = switch (_view) {
      'unread' => 0,
      'all' => 1,
      'github' => 2,
      'starred' => 3,
      _ => 1,
    };

    return Scaffold(
      appBar: AppBar(
        title: const Text('Prism', style: TextStyle(fontWeight: FontWeight.bold)),
        actions: [
          IconButton(
            icon: _syncing
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.sync_rounded),
            onPressed: _triggerSync,
          ),
          IconButton(
            icon: const Icon(Icons.settings_outlined),
            onPressed: _showSettingsSheet,
          ),
        ],
      ),
      body: _buildFeed(wide: false),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _showQuickSaveSheet,
        icon: const Icon(Icons.add),
        label: const Text('随手存'),
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: tabIndex,
        onDestinationSelected: (idx) {
          setState(() {
            _selectedCollection = null;
            _selectedTag = null;
            _selectedLang = null;
            _view = switch (idx) {
              0 => 'unread',
              1 => 'all',
              2 => 'github',
              _ => 'starred',
            };
          });
          _reloadLocal();
        },
        destinations: const [
          NavigationDestination(icon: Icon(Icons.inbox_outlined), selectedIcon: Icon(Icons.inbox), label: '稍后读'),
          NavigationDestination(icon: Icon(Icons.layers_outlined), selectedIcon: Icon(Icons.layers), label: '全部'),
          NavigationDestination(icon: Icon(Icons.code_rounded), label: 'GitHub'),
          NavigationDestination(icon: Icon(Icons.star_outline_rounded), selectedIcon: Icon(Icons.star_rounded), label: '星标'),
        ],
      ),
    );
  }
}
