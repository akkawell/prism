import 'package:app/core/url_utils.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('extracts and normalizes messy mobile share text with GitHub repo', () {
    final norm = normalizeBookmarkUrl(
      '【好文推荐】来看看 https://github.com/honojs/hono?utm_source=wechat&spm=a1。复制打开',
    );
    expect(norm, isNotNull);
    expect(norm!.canonicalUrl, 'https://github.com/honojs/hono');
    expect(norm.type, 'github_repo');
  });

  test('preserves GitHub code line anchor #L10-L25', () {
    final norm = normalizeBookmarkUrl(
      'https://github.com/honojs/hono/blob/main/src/hono.ts?utm_medium=ios#L10-L25',
    );
    expect(norm, isNotNull);
    expect(norm!.canonicalUrl, 'https://github.com/honojs/hono/blob/main/src/hono.ts#L10-L25');
    expect(norm.type, 'github_code');
  });

  test('prepares safe CJK + English FTS5 query', () {
    expect(prepareFtsText('个人书签Cloudflare'), '个 人 书 签 Cloudflare');
    expect(toSafeFtsQuery('书签 workers c++'), '"书 签" "workers"* "c"*');
  });
}
