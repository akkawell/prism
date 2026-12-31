import 'package:app/models/bookmark.dart';
import 'package:app/ui/theme/prism_theme.dart';
import 'package:app/ui/widgets/bookmark_card.dart';
import 'package:flutter/cupertino.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets('renders GitHub repo card with stars, language, and Archived badge in Cupertino theme',
      (tester) async {
    final bm = Bookmark(
      id: '1',
      url: 'https://github.com/honojs/hono',
      domain: 'github.com',
      type: 'github_repo',
      title: 'honojs/hono',
      description: 'Ultrafast Web framework for Cloudflare Workers',
      tags: const ['cloudflare'],
      meta: const {
        'owner': 'honojs',
        'language': 'TypeScript',
        'languageColor': '#3178c6',
        'stars': 23450,
        'license': 'MIT',
        'archived': true,
      },
      hasSnapshot: true,
      snapshotFormat: 'markdown',
      createdAt: 1700000000000,
    );

    await tester.pumpWidget(
      CupertinoApp(
        theme: buildPrismCupertinoTheme(Brightness.light),
        home: CupertinoPageScaffold(
          child: Center(
            child: BookmarkCardWidget(
              bookmark: bm,
              onTap: () {},
              onToggleStar: () {},
              onToggleRead: () {},
              onDelete: () {},
            ),
          ),
        ),
      ),
    );

    expect(find.text('honojs/hono'), findsOneWidget);
    expect(find.text('TypeScript'), findsOneWidget);
    expect(find.text('23k'), findsOneWidget);
    expect(find.text('Archived'), findsOneWidget);
    expect(find.text('README 离线'), findsOneWidget);
  });
}
