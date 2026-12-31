import 'dart:ui';

import 'package:flutter/cupertino.dart';
import 'package:flutter/services.dart';

import '../../core/url_utils.dart';
import '../../data/local_database.dart';
import '../../models/bookmark.dart';
import '../../services/api_service.dart';
import '../../services/auth_service.dart';
import '../../services/share_channel.dart';
import '../../services/sync_service.dart';
import '../theme/prism_theme.dart';
import '../widgets/bookmark_card.dart';
import '../widgets/prism_logo.dart';
import '../widgets/prism_toast.dart';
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
  String _displayMode = 'grid'; // 'grid' | 'list' | 'card'
  bool _onlyGitHub = false;

  List<Bookmark> _bookmarks = const [];
  List<CollectionItem> _collections = const [];
  List<LanguageFacet> _languages = const [];
  Bookmark? _selectedBookmark;
  bool _syncing = false;
  String? _clipboardUrl;

  final _searchCtrl = TextEditingController();

  String get _viewTitle => switch (_view) {
        'unread' => '稍后读',
        'github' => 'GitHub',
        'starred' => '星标',
        'untagged' => '待整理',
        _ => _selectedTag != null
            ? '#$_selectedTag'
            : (_selectedCollection != null
                ? (_collections
                        .where((c) => c.id == _selectedCollection)
                        .map((c) => c.name)
                        .firstOrNull ??
                    '合集')
                : '全部书签'),
      };

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _displayMode = widget.db.getDisplayMode();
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
    final effectiveView = (_view == 'github' || _onlyGitHub) ? 'github' : _view;
    setState(() {
      _bookmarks = widget.db.queryBookmarks(
        view: effectiveView,
        query: _query,
        collectionId: _selectedCollection,
        tag: _selectedTag,
        githubLanguage: effectiveView == 'github' ? _selectedLang : null,
        sort: effectiveView == 'github' ? _sort : 'created',
      );
      _collections = widget.db.listCollections();
      _languages = widget.db.getGitHubLanguages();
    });
  }

  void _cycleDisplayMode() {
    HapticFeedback.selectionClick();
    final next = switch (_displayMode) {
      'grid' => 'list',
      'list' => 'card',
      _ => 'grid',
    };
    widget.db.setDisplayMode(next);
    setState(() => _displayMode = next);
  }

  IconData get _displayModeIcon => switch (_displayMode) {
        'grid' => CupertinoIcons.square_grid_2x2,
        'list' => CupertinoIcons.list_bullet,
        _ => CupertinoIcons.rectangle_grid_1x2,
      };

  Future<void> _triggerSync() async {
    if (_syncing) return;
    setState(() => _syncing = true);
    await widget.sync.syncNow(onDataUpdated: () {
      if (mounted) _reloadLocal();
    });
    if (mounted) setState(() => _syncing = false);
  }

  void _showQuickSaveSheet({String? prefill}) {
    HapticFeedback.mediumImpact();
    final inputCtrl = TextEditingController(text: prefill ?? '');
    final tagsCtrl = TextEditingController();
    final noteCtrl = TextEditingController();

    showCupertinoModalPopup<void>(
      context: context,
      builder: (ctx) {
        final p = PrismPalette.of(ctx);
        return Padding(
          padding: EdgeInsets.only(bottom: MediaQuery.of(ctx).viewInsets.bottom),
          child: ClipRRect(
            borderRadius: const BorderRadius.vertical(top: Radius.circular(26)),
            child: BackdropFilter(
              filter: ImageFilter.blur(sigmaX: 24, sigmaY: 24),
              child: Container(
                padding: EdgeInsets.fromLTRB(20, 12, 20, MediaQuery.of(ctx).padding.bottom + 20),
                decoration: BoxDecoration(
                  color: p.surface.withValues(alpha: 0.96),
                  borderRadius: const BorderRadius.vertical(top: Radius.circular(26)),
                  border: Border(top: BorderSide(color: p.glassBorder, width: 0.7)),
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
                    const SizedBox(height: 16),
                    Row(
                      children: [
                        Text(
                          '随手收藏',
                          style: TextStyle(
                            fontSize: 19,
                            fontWeight: FontWeight.w700,
                            letterSpacing: -0.4,
                            color: p.textPrimary,
                          ),
                        ),
                        const Spacer(),
                        CupertinoButton(
                          padding: EdgeInsets.zero,
                          onPressed: () => Navigator.pop(ctx),
                          child: Icon(CupertinoIcons.xmark_circle_fill, color: p.textTertiary, size: 22),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    CupertinoTextField(
                      controller: inputCtrl,
                      autofocus: true,
                      maxLines: 2,
                      minLines: 2,
                      padding: const EdgeInsets.all(12),
                      placeholder: '粘贴网址，或微信/小红书/GitHub 分享口令',
                      decoration: BoxDecoration(
                        color: p.surfaceSecondary,
                        borderRadius: BorderRadius.circular(13),
                      ),
                      style: TextStyle(color: p.textPrimary, fontSize: 14.5),
                    ),
                    const SizedBox(height: 10),
                    CupertinoTextField(
                      controller: tagsCtrl,
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
                      placeholder: '标签（空格或逗号分隔）',
                      prefix: Padding(
                        padding: const EdgeInsets.only(left: 12),
                        child: Icon(CupertinoIcons.number, size: 15, color: p.textTertiary),
                      ),
                      decoration: BoxDecoration(
                        color: p.surfaceSecondary,
                        borderRadius: BorderRadius.circular(13),
                      ),
                      style: TextStyle(color: p.textPrimary, fontSize: 14),
                    ),
                    const SizedBox(height: 10),
                    CupertinoTextField(
                      controller: noteCtrl,
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
                      placeholder: '个人备注（可选）',
                      prefix: Padding(
                        padding: const EdgeInsets.only(left: 12),
                        child: Icon(CupertinoIcons.text_quote, size: 15, color: p.textTertiary),
                      ),
                      decoration: BoxDecoration(
                        color: p.surfaceSecondary,
                        borderRadius: BorderRadius.circular(13),
                      ),
                      style: TextStyle(color: p.textPrimary, fontSize: 14),
                    ),
                    const SizedBox(height: 16),
                    CupertinoButton(
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      color: p.accent,
                      borderRadius: BorderRadius.circular(14),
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
                          PrismToast.show(context, '已收藏，正在同步云端', icon: CupertinoIcons.checkmark_alt);
                        } catch (e) {
                          PrismToast.show(context, e.toString().replaceFirst('FormatException: ', ''));
                        }
                      },
                      child: const Text(
                        '立即收藏',
                        style: TextStyle(
                          fontSize: 15.5,
                          fontWeight: FontWeight.w600,
                          color: CupertinoColors.white,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        );
      },
    );
  }

  void _showSettingsSheet() {
    HapticFeedback.lightImpact();
    final ghCtrl = TextEditingController();
    showCupertinoModalPopup<void>(
      context: context,
      builder: (ctx) {
        final p = PrismPalette.of(ctx);
        return Padding(
          padding: EdgeInsets.only(bottom: MediaQuery.of(ctx).viewInsets.bottom),
          child: Container(
            padding: EdgeInsets.fromLTRB(18, 12, 18, MediaQuery.of(ctx).padding.bottom + 24),
            decoration: BoxDecoration(
              color: p.canvas,
              borderRadius: const BorderRadius.vertical(top: Radius.circular(26)),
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
                const SizedBox(height: 16),
                // Account card
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: p.surface,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: p.border, width: 0.7),
                  ),
                  child: Row(
                    children: [
                      const PrismLogo(size: 40),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              widget.user.displayName,
                              style: TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w600,
                                color: p.textPrimary,
                              ),
                            ),
                            Text(
                              widget.user.email ?? '未绑定邮箱',
                              style: TextStyle(fontSize: 12.5, color: p.textSecondary),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 14),
                // GitHub stars import card
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: p.surface,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: p.border, width: 0.7),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        '导入 GitHub Stars',
                        style: TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w600,
                          color: p.textPrimary,
                        ),
                      ),
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          Expanded(
                            child: CupertinoTextField(
                              controller: ghCtrl,
                              placeholder: 'GitHub 用户名',
                              padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 9),
                              decoration: BoxDecoration(
                                color: p.surfaceSecondary,
                                borderRadius: BorderRadius.circular(10),
                              ),
                              style: TextStyle(fontSize: 14, color: p.textPrimary),
                            ),
                          ),
                          const SizedBox(width: 8),
                          CupertinoButton(
                            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 9),
                            color: p.accent,
                            borderRadius: BorderRadius.circular(10),
                            onPressed: () async {
                              final u = ghCtrl.text.trim();
                              if (u.isEmpty) return;
                              try {
                                final res = await widget.api.importGitHubStars(u);
                                if (ctx.mounted) Navigator.pop(ctx);
                                _triggerSync();
                                if (mounted) {
                                  PrismToast.show(context, '已导入 ${res['imported']} 个仓库');
                                }
                              } catch (e) {
                                if (mounted) PrismToast.show(context, '导入失败：$e');
                              }
                            },
                            child: const Text(
                              '导入',
                              style: TextStyle(fontSize: 13.5, color: CupertinoColors.white),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 14),
                CupertinoButton(
                  color: p.surface,
                  borderRadius: BorderRadius.circular(14),
                  onPressed: () async {
                    Navigator.pop(ctx);
                    await widget.auth.signOut();
                    widget.db.clearAllUserData();
                    widget.onSignedOut();
                  },
                  child: Text(
                    '退出登录',
                    style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: p.danger),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _buildFloatingTabBar(PrismPalette p) {
    final items = [
      ('unread', '稍后读', CupertinoIcons.tray, CupertinoIcons.tray_fill),
      ('all', '全部', CupertinoIcons.square_stack, CupertinoIcons.square_stack_fill),
      ('starred', '星标', CupertinoIcons.star, CupertinoIcons.star_fill),
    ];

    return Positioned(
      left: 16,
      right: 16,
      bottom: MediaQuery.of(context).padding.bottom + 12,
      child: Row(
        children: [
          Expanded(
            child: ClipRRect(
              borderRadius: BorderRadius.circular(999),
              child: BackdropFilter(
                filter: ImageFilter.blur(sigmaX: 28, sigmaY: 28),
                child: Container(
                  height: 58,
                  padding: const EdgeInsets.all(4),
                  decoration: BoxDecoration(
                    color: p.glassFill,
                    borderRadius: BorderRadius.circular(999),
                    border: Border.all(color: p.glassBorder, width: 0.8),
                    boxShadow: [
                      BoxShadow(
                        color: p.shadow.withValues(alpha: p.isDark ? 0.45 : 0.12),
                        blurRadius: 24,
                        offset: const Offset(0, 8),
                      ),
                    ],
                  ),
                  child: Row(
                    children: [
                      for (final (key, label, icon, activeIcon) in items)
                        Expanded(
                          child: GestureDetector(
                            behavior: HitTestBehavior.opaque,
                            onTap: () {
                              HapticFeedback.selectionClick();
                              setState(() {
                                _selectedCollection = null;
                                _selectedTag = null;
                                _selectedLang = null;
                                _onlyGitHub = false;
                                _view = key;
                              });
                              _reloadLocal();
                            },
                            child: AnimatedContainer(
                              duration: const Duration(milliseconds: 220),
                              curve: Curves.easeOutCubic,
                              decoration: BoxDecoration(
                                color: _view == key ? p.accentSoft : const Color(0x00000000),
                                borderRadius: BorderRadius.circular(999),
                              ),
                              child: Column(
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: [
                                  Icon(
                                    _view == key ? activeIcon : icon,
                                    size: 19,
                                    color: _view == key ? p.accent : p.textSecondary,
                                  ),
                                  const SizedBox(height: 2),
                                  Text(
                                    label,
                                    style: TextStyle(
                                      fontSize: 10.5,
                                      fontWeight: _view == key ? FontWeight.w600 : FontWeight.w500,
                                      color: _view == key ? p.accent : p.textSecondary,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
              ),
            ),
          ),
          const SizedBox(width: 10),
          // Crisp circular Prism capture button
          GestureDetector(
            onTap: _showQuickSaveSheet,
            child: Container(
              width: 58,
              height: 58,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                gradient: PrismPalette.prismGradient,
                boxShadow: [
                  BoxShadow(
                    color: p.accent.withValues(alpha: 0.38),
                    blurRadius: 18,
                    offset: const Offset(0, 6),
                  ),
                ],
              ),
              child: const Icon(CupertinoIcons.add, size: 26, color: CupertinoColors.white),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildListSlivers(PrismPalette p, {required bool wide}) {
    final topPad = MediaQuery.of(context).padding.top;
    return Column(
      children: [
        // Single-row pinned frosted header — title & icons strictly vertically aligned
        ClipRect(
          child: BackdropFilter(
            filter: ImageFilter.blur(sigmaX: 20, sigmaY: 20),
            child: Container(
              padding: EdgeInsets.fromLTRB(18, topPad + 6, 12, 8),
              decoration: BoxDecoration(
                color: p.canvas.withValues(alpha: 0.88),
              ),
              child: SizedBox(
                height: 40,
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.center,
                  children: [
                    Expanded(
                      child: Text(
                        _viewTitle,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 22,
                          fontWeight: FontWeight.w700,
                          letterSpacing: -0.55,
                          color: p.textPrimary,
                        ),
                      ),
                    ),
                    CupertinoButton(
                      padding: const EdgeInsets.symmetric(horizontal: 7),
                      minimumSize: const Size(34, 34),
                      onPressed: _cycleDisplayMode,
                      child: Icon(_displayModeIcon, size: 19, color: p.textSecondary),
                    ),
                    CupertinoButton(
                      padding: const EdgeInsets.symmetric(horizontal: 7),
                      minimumSize: const Size(34, 34),
                      onPressed: _triggerSync,
                      child: _syncing
                          ? const CupertinoActivityIndicator(radius: 8)
                          : Icon(CupertinoIcons.arrow_2_circlepath, size: 19, color: p.textSecondary),
                    ),
                    CupertinoButton(
                      padding: const EdgeInsets.symmetric(horizontal: 6),
                      minimumSize: const Size(34, 34),
                      onPressed: wide ? _showQuickSaveSheet : _showSettingsSheet,
                      child: Icon(
                        wide ? CupertinoIcons.add_circled : CupertinoIcons.person_crop_circle,
                        size: 22,
                        color: p.textPrimary,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
        Expanded(
          child: CustomScrollView(
            physics: const BouncingScrollPhysics(parent: AlwaysScrollableScrollPhysics()),
            slivers: [
              CupertinoSliverRefreshControl(onRefresh: _triggerSync),

        // Search field + contextual pills
        SliverToBoxAdapter(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
            child: Column(
              children: [
                CupertinoSearchTextField(
                  controller: _searchCtrl,
                  placeholder: '搜索标题、备注、README',
                  backgroundColor: p.surfaceSecondary,
                  style: TextStyle(color: p.textPrimary, fontSize: 15),
                  onChanged: (v) {
                    setState(() => _query = v);
                    _reloadLocal();
                  },
                ),
                if (_clipboardUrl != null) ...[
                  const SizedBox(height: 10),
                  GestureDetector(
                    onTap: () => _showQuickSaveSheet(prefill: _clipboardUrl),
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 10),
                      decoration: BoxDecoration(
                        color: p.accentSoft,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: p.accent.withValues(alpha: 0.25), width: 0.7),
                      ),
                      child: Row(
                        children: [
                          Icon(CupertinoIcons.link, size: 16, color: p.accent),
                          const SizedBox(width: 9),
                          Expanded(
                            child: Text(
                              _clipboardUrl!,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w500,
                                color: p.accent,
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          Text(
                            '收藏',
                            style: TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w700,
                              color: p.accent,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
                if (_view == 'all' || _view == 'github' || _onlyGitHub) ...[
                  const SizedBox(height: 10),
                  SizedBox(
                    height: 32,
                    child: ListView(
                      scrollDirection: Axis.horizontal,
                      children: [
                        _FilterPill(
                          label: '全部',
                          selected: !_onlyGitHub && _view != 'github' && _selectedLang == null,
                          p: p,
                          onTap: () {
                            setState(() {
                              _onlyGitHub = false;
                              _selectedLang = null;
                              if (_view == 'github') _view = 'all';
                            });
                            _reloadLocal();
                          },
                        ),
                        _FilterPill(
                          label: 'GitHub',
                          selected: (_onlyGitHub || _view == 'github') && _selectedLang == null,
                          p: p,
                          onTap: () {
                            setState(() {
                              _onlyGitHub = true;
                              _selectedLang = null;
                            });
                            _reloadLocal();
                          },
                        ),
                        if (_onlyGitHub || _view == 'github') ...[
                          for (final facet in _languages)
                            _FilterPill(
                              label: '${facet.language} ${facet.count}',
                              selected: _selectedLang == facet.language,
                              p: p,
                              onTap: () {
                                setState(() {
                                  _onlyGitHub = true;
                                  _selectedLang = facet.language;
                                });
                                _reloadLocal();
                              },
                            ),
                          _FilterPill(
                            label: _sort == 'stars' ? '★ 最多' : '最新',
                            selected: _sort == 'stars',
                            p: p,
                            onTap: () {
                              setState(() => _sort = _sort == 'stars' ? 'created' : 'stars');
                              _reloadLocal();
                            },
                          ),
                        ],
                      ],
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),

        if (_bookmarks.isEmpty)
          SliverFillRemaining(
            hasScrollBody: false,
            child: Padding(
              padding: const EdgeInsets.only(bottom: 100),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  const PrismLogo(size: 52),
                  const SizedBox(height: 16),
                  Text(
                    '这里还空着',
                    style: TextStyle(
                      fontSize: 17,
                      fontWeight: FontWeight.w600,
                      color: p.textPrimary,
                    ),
                  ),
                  const SizedBox(height: 5),
                  Text(
                    '点右下角 + 粘贴链接，或从其他 App 分享过来',
                    style: TextStyle(fontSize: 13.5, color: p.textSecondary),
                  ),
                ],
              ),
            ),
          )
        else if (_displayMode == 'grid')
          SliverPadding(
            padding: EdgeInsets.fromLTRB(
              16,
              6,
              16,
              wide ? 28 : MediaQuery.of(context).padding.bottom + 96,
            ),
            sliver: SliverGrid(
              gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                crossAxisCount: wide ? 2 : 2,
                crossAxisSpacing: 10,
                mainAxisSpacing: 10,
                childAspectRatio: 1.04,
              ),
              delegate: SliverChildBuilderDelegate(
                (_, idx) {
                  final bm = _bookmarks[idx];
                  return BookmarkGridTile(
                    bookmark: bm,
                    isSelected: wide && _selectedBookmark?.id == bm.id,
                    onTap: () {
                      if (wide) {
                        setState(() => _selectedBookmark = bm);
                      } else {
                        Navigator.of(context).push(
                          CupertinoPageRoute<void>(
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
                      PrismToast.show(context, bm.isStarred ? '已取消星标' : '已加星标');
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
                      PrismToast.show(context, '已删除');
                    },
                    onCopyUrl: () => PrismToast.show(context, '已复制链接', icon: CupertinoIcons.doc_on_doc),
                  );
                },
                childCount: _bookmarks.length,
              ),
            ),
          )
        else
          SliverPadding(
            padding: EdgeInsets.only(
              top: 4,
              bottom: wide ? 28 : MediaQuery.of(context).padding.bottom + 96,
            ),
            sliver: SliverList(
              delegate: SliverChildBuilderDelegate(
                (_, idx) {
                  final bm = _bookmarks[idx];
                  final isFirst = idx == 0;
                  final isLast = idx == _bookmarks.length - 1;
                  final isList = _displayMode == 'list';
                  final swipeRadius = isList
                      ? BorderRadius.vertical(
                          top: Radius.circular(isFirst ? 16 : 0),
                          bottom: Radius.circular(isLast ? 16 : 0),
                        )
                      : BorderRadius.circular(18);
                  return Dismissible(
                    key: ValueKey('${bm.id}_$_displayMode'),
                    background: Container(
                      margin: EdgeInsets.symmetric(horizontal: 16, vertical: isList ? 0 : 5),
                      decoration: BoxDecoration(
                        color: p.success,
                        borderRadius: swipeRadius,
                      ),
                      alignment: Alignment.centerLeft,
                      padding: const EdgeInsets.only(left: 22),
                      child: const Icon(CupertinoIcons.checkmark_alt, color: CupertinoColors.white),
                    ),
                    secondaryBackground: Container(
                      margin: EdgeInsets.symmetric(horizontal: 16, vertical: isList ? 0 : 5),
                      decoration: BoxDecoration(
                        color: p.danger,
                        borderRadius: swipeRadius,
                      ),
                      alignment: Alignment.centerRight,
                      padding: const EdgeInsets.only(right: 22),
                      child: const Icon(CupertinoIcons.trash, color: CupertinoColors.white),
                    ),
                    confirmDismiss: (direction) async {
                      HapticFeedback.lightImpact();
                      if (direction == DismissDirection.startToEnd) {
                        widget.db.updateBookmarkLocal(bm.copyWith(isUnread: !bm.isUnread));
                        _reloadLocal();
                        _triggerSync();
                        PrismToast.show(context, bm.isUnread ? '已标为已读' : '已放回稍后读');
                        return false;
                      }
                      return true;
                    },
                    onDismissed: (_) {
                      widget.db.deleteBookmarkLocal(bm.id);
                      _reloadLocal();
                      _triggerSync();
                      PrismToast.show(context, '已删除', icon: CupertinoIcons.trash);
                    },
                    child: BookmarkCardWidget(
                      bookmark: bm,
                      compact: isList,
                      isFirst: isFirst,
                      isLast: isLast,
                      isSelected: wide && _selectedBookmark?.id == bm.id,
                      onTap: () {
                        if (wide) {
                          setState(() => _selectedBookmark = bm);
                        } else {
                          Navigator.of(context).push(
                            CupertinoPageRoute<void>(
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
                        PrismToast.show(context, bm.isStarred ? '已取消星标' : '已加星标');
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
                        PrismToast.show(context, '已删除');
                      },
                      onCopyUrl: () => PrismToast.show(context, '已复制链接', icon: CupertinoIcons.doc_on_doc),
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
                childCount: _bookmarks.length,
              ),
            ),
          ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _buildDesktopSidebar(PrismPalette p) {
    final views = [
      ('unread', '稍后读', CupertinoIcons.tray),
      ('all', '全部书签', CupertinoIcons.square_stack),
      ('starred', '星标常用', CupertinoIcons.star),
      ('github', 'GitHub', CupertinoIcons.chevron_left_slash_chevron_right),
      ('untagged', '待整理', CupertinoIcons.tag),
    ];

    return Container(
      width: 224,
      decoration: BoxDecoration(
        color: p.surface,
        border: Border(right: BorderSide(color: p.border, width: 0.6)),
      ),
      child: SafeArea(
        child: Column(
          children: [
            const Padding(
              padding: EdgeInsets.fromLTRB(16, 16, 16, 14),
              child: Row(
                children: [
                  PrismLogo(size: 28),
                  SizedBox(width: 9),
                  Text('Prism', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
                ],
              ),
            ),
            Expanded(
              child: ListView(
                padding: const EdgeInsets.symmetric(horizontal: 10),
                children: [
                  for (final (key, label, icon) in views)
                    GestureDetector(
                      onTap: () {
                        setState(() {
                          _view = key;
                          _selectedCollection = null;
                          _selectedTag = null;
                          _selectedLang = null;
                        });
                        _reloadLocal();
                      },
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
                        margin: const EdgeInsets.only(bottom: 2),
                        decoration: BoxDecoration(
                          color: _view == key && _selectedCollection == null
                              ? p.accentSoft
                              : const Color(0x00000000),
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Row(
                          children: [
                            Icon(
                              icon,
                              size: 16,
                              color: _view == key ? p.accent : p.textSecondary,
                            ),
                            const SizedBox(width: 10),
                            Text(
                              label,
                              style: TextStyle(
                                fontSize: 14,
                                fontWeight: _view == key ? FontWeight.w600 : FontWeight.w500,
                                color: _view == key ? p.accent : p.textPrimary,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                ],
              ),
            ),
            GestureDetector(
              onTap: _showSettingsSheet,
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Row(
                  children: [
                    Icon(CupertinoIcons.person_crop_circle, size: 19, color: p.textSecondary),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        widget.user.displayName,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 13.5, color: p.textSecondary),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = PrismPalette.of(context);
    final wide = MediaQuery.of(context).size.width >= 780;

    if (wide) {
      return CupertinoPageScaffold(
        backgroundColor: p.canvas,
        child: Row(
          children: [
            _buildDesktopSidebar(p),
            SizedBox(
              width: 390,
              child: _buildListSlivers(p, wide: true),
            ),
            Expanded(
              child: Container(
                decoration: BoxDecoration(
                  color: p.surface,
                  border: Border(left: BorderSide(color: p.border, width: 0.6)),
                ),
                child: _selectedBookmark != null
                    ? ReaderPane(
                        bookmark: _selectedBookmark!,
                        db: widget.db,
                        api: widget.api,
                        showNavBar: false,
                        onUpdated: (u) {
                          widget.db.updateBookmarkLocal(u);
                          setState(() => _selectedBookmark = u);
                          _reloadLocal();
                        },
                      )
                    : Center(
                        child: Text(
                          '选择一条书签以离线阅读',
                          style: TextStyle(fontSize: 14, color: p.textTertiary),
                        ),
                      ),
              ),
            ),
          ],
        ),
      );
    }

    return CupertinoPageScaffold(
      backgroundColor: p.canvas,
      child: Stack(
        children: [
          _buildListSlivers(p, wide: false),
          _buildFloatingTabBar(p),
        ],
      ),
    );
  }
}

class _FilterPill extends StatelessWidget {
  const _FilterPill({
    required this.label,
    required this.selected,
    required this.p,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final PrismPalette p;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        margin: const EdgeInsets.only(right: 6),
        padding: const EdgeInsets.symmetric(horizontal: 12),
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: selected ? p.textPrimary : p.surface,
          borderRadius: BorderRadius.circular(999),
          border: Border.all(
            color: selected ? p.textPrimary : p.border,
            width: 0.7,
          ),
        ),
        child: Text(
          label,
          style: TextStyle(
            fontSize: 12,
            fontWeight: FontWeight.w600,
            color: selected ? p.surface : p.textSecondary,
          ),
        ),
      ),
    );
  }
}
