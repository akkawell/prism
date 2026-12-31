import 'dart:convert';
import 'dart:math';

import 'package:crypto/crypto.dart';

const _trackingParams = {
  'spm',
  'from',
  'isappinstalled',
  'fbclid',
  'gclid',
  'igshid',
  'mkt_tok',
  'ref_src',
  'ref_url',
  's',
  't',
  'share_token',
  'share_id',
  'vd_source',
};

const _githubNonRepoSegments = {
  'trending',
  'topics',
  'explore',
  'search',
  'settings',
  'notifications',
  'orgs',
  'marketplace',
  'sponsors',
  'features',
  'pricing',
  'login',
  'signup',
  'join',
  'about',
  'security',
  'team',
  'enterprise',
  'collections',
  'events',
  'pulls',
  'issues',
  'codespaces',
  'discussions',
  'account',
};

final _urlExtractRe = RegExp(
  r'''https?://[^\s"'<>，。！？；：、（）【】《》「」『』]+''',
  caseSensitive: false,
);
final _trailingPunctRe = RegExp(r'''[.,!?;:'"\]}>、。，！？；：）》】」』]+$''');
final _githubSemanticHashRe = RegExp(
  r'^#(L\d+(-L\d+)?|issuecomment-\d+|discussioncomment-\d+|r\d+)$',
  caseSensitive: false,
);
final _cjkCharRe = RegExp(r'([\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af])');
final _cjkRunRe = RegExp(r'[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]+');
final _alnumRunRe = RegExp(r'[a-zA-Z0-9_]+');

class NormalizedBookmarkUrl {
  const NormalizedBookmarkUrl({
    required this.canonicalUrl,
    required this.rawUrl,
    required this.domain,
    required this.type,
  });

  final String canonicalUrl;
  final String rawUrl;
  final String domain;
  final String type;
}

String? extractUrlFromInput(String input) {
  final trimmed = input.trim();
  if (trimmed.isEmpty) return null;

  final match = _urlExtractRe.firstMatch(trimmed);
  if (match == null) {
    if (!RegExp(r'\s').hasMatch(trimmed) &&
        RegExp(r'^[a-z0-9-]+(\.[a-z0-9-]+)+(/.*)?$', caseSensitive: false)
            .hasMatch(trimmed)) {
      return 'https://$trimmed';
    }
    return null;
  }

  var candidate = match.group(0)!.replaceFirst(_trailingPunctRe, '');
  while (candidate.endsWith(')')) {
    final opens = '('.allMatches(candidate).length;
    final closes = ')'.allMatches(candidate).length;
    if (closes > opens) {
      candidate = candidate
          .substring(0, candidate.length - 1)
          .replaceFirst(_trailingPunctRe, '');
    } else {
      break;
    }
  }

  final uri = Uri.tryParse(candidate);
  if (uri == null || (uri.scheme != 'http' && uri.scheme != 'https')) {
    return null;
  }
  return uri.toString();
}

String classifyUrlType(Uri uri) {
  final host = uri.host.toLowerCase();
  final parts = uri.pathSegments.where((s) => s.isNotEmpty).toList();

  if (host == 'gist.github.com' && parts.isNotEmpty) {
    return 'github_gist';
  }

  if (host == 'github.com' || host == 'www.github.com') {
    if (parts.length >= 2 && !_githubNonRepoSegments.contains(parts[0].toLowerCase())) {
      if (parts.length >= 4 && parts[2] == 'blob') return 'github_code';
      if (parts.length >= 4 &&
          (parts[2] == 'issues' || parts[2] == 'pull') &&
          RegExp(r'^\d+$').hasMatch(parts[3])) {
        return 'github_issue';
      }
      if (parts.length == 2) return 'github_repo';
    }
  }

  return 'article';
}

NormalizedBookmarkUrl? normalizeBookmarkUrl(String rawInput) {
  final extracted = extractUrlFromInput(rawInput);
  if (extracted == null) return null;
  final uri = Uri.tryParse(extracted);
  if (uri == null) return null;

  var host = uri.host.toLowerCase();
  if (host == 'www.github.com') host = 'github.com';

  final scheme = uri.scheme.toLowerCase();
  final int? port =
      (scheme == 'https' && uri.port == 443) || (scheme == 'http' && uri.port == 80)
          ? null
          : (uri.hasPort ? uri.port : null);

  final kept = <MapEntry<String, String>>[];
  uri.queryParametersAll.forEach((key, values) {
    final lower = key.toLowerCase();
    if (lower.startsWith('utm_') || _trackingParams.contains(lower)) return;
    for (final v in values) {
      kept.add(MapEntry(key, v));
    }
  });
  kept.sort((a, b) {
    final k = a.key.compareTo(b.key);
    return k != 0 ? k : a.value.compareTo(b.value);
  });

  var path = uri.path;
  if (path.length > 1) {
    path = path.replaceAll(RegExp(r'/+$'), '');
    if (path.isEmpty) path = '/';
  }

  final isGitHub = host == 'github.com' || host == 'gist.github.com';
  if (host == 'github.com') {
    final segs = path.split('/').where((s) => s.isNotEmpty).toList();
    if (segs.length == 2 && segs[1].endsWith('.git')) {
      segs[1] = segs[1].substring(0, segs[1].length - 4);
      path = '/${segs.join('/')}';
    }
  }

  final rawFrag = uri.fragment.isNotEmpty ? '#${uri.fragment}' : '';
  final keptFrag =
      isGitHub && rawFrag.isNotEmpty && _githubSemanticHashRe.hasMatch(rawFrag)
          ? uri.fragment
          : null;

  final queryStr = kept.isEmpty
      ? null
      : kept
          .map((e) => '${Uri.encodeQueryComponent(e.key)}=${Uri.encodeQueryComponent(e.value)}')
          .join('&');

  final normalized = Uri(
    scheme: scheme,
    host: host,
    port: port,
    path: path.isEmpty ? null : path,
    query: queryStr,
    fragment: keptFrag,
  );

  final canonical = normalized.toString();
  final type = classifyUrlType(normalized);
  final domain = host.startsWith('www.') ? host.substring(4) : host;

  return NormalizedBookmarkUrl(
    canonicalUrl: canonical,
    rawUrl: rawInput.trim(),
    domain: domain,
    type: type,
  );
}

String deriveTitleFromUrl(String urlStr) {
  final uri = Uri.tryParse(urlStr);
  if (uri == null) return urlStr;
  final parts = uri.pathSegments.where((s) => s.isNotEmpty).toList();
  if ((uri.host == 'github.com' || uri.host == 'www.github.com') && parts.length >= 2) {
    if (parts.length >= 4 && parts[2] == 'blob') {
      final hash = uri.fragment.isNotEmpty ? '#${uri.fragment}' : '';
      return '${parts[0]}/${parts[1]} · ${parts.sublist(4).join('/')}$hash';
    }
    return '${parts[0]}/${parts[1]}';
  }
  if (parts.isNotEmpty) {
    return Uri.decodeComponent(parts.last);
  }
  return uri.host;
}

String sha256Hex(String input) {
  return sha256.convert(utf8.encode(input)).toString();
}

String uuidv7() {
  final rng = Random.secure();
  final bytes = List<int>.generate(16, (_) => rng.nextInt(256));
  final now = DateTime.now().millisecondsSinceEpoch;
  bytes[0] = (now >> 40) & 0xff;
  bytes[1] = (now >> 32) & 0xff;
  bytes[2] = (now >> 24) & 0xff;
  bytes[3] = (now >> 16) & 0xff;
  bytes[4] = (now >> 8) & 0xff;
  bytes[5] = now & 0xff;
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  final hex = bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join();
  return '${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20)}';
}

String prepareFtsText(String text) {
  if (text.isEmpty) return '';
  return text
      .replaceAllMapped(_cjkCharRe, (m) => ' ${m.group(1)} ')
      .replaceAll(RegExp(r'\s+'), ' ')
      .trim();
}

String toSafeFtsQuery(String raw) {
  final trimmed = raw.trim();
  if (trimmed.isEmpty) return '';

  final clauses = <String>[];
  for (final chunk in trimmed.split(RegExp(r'\s+'))) {
    final cleaned = chunk.replaceAll(RegExp(r'''["*^():;{}\[\]\\/!@#$%&+=~`<>|?,.\-']'''), ' ');
    for (final m in _cjkRunRe.allMatches(cleaned)) {
      final run = m.group(0)!;
      final spaced = run.runes.map((r) => String.fromCharCode(r)).join(' ');
      if (spaced.isNotEmpty) clauses.add('"$spaced"');
    }
    final withoutCjk = cleaned.replaceAll(_cjkRunRe, ' ');
    for (final m in _alnumRunRe.allMatches(withoutCjk)) {
      clauses.add('"${m.group(0)!.toLowerCase()}"*');
    }
  }
  return clauses.toSet().take(12).join(' ');
}

class ParsedSearchIntent {
  const ParsedSearchIntent({required this.query, this.types});
  final String query;
  final List<String>? types;
}

const _articleKw = {'文章', '博客', '教程', 'article', 'articles', 'blog', 'post'};
const _githubKw = {'项目', '开源', '仓库', '库', 'repo', 'repos', 'project', 'projects', 'github'};
const _codeKw = {'代码', '源码', 'code', 'snippet'};
const _issueKw = {'issue', 'pr', 'pull'};

ParsedSearchIntent parseSearchIntent(String raw) {
  final trimmed = raw.trim();
  if (trimmed.isEmpty) return const ParsedSearchIntent(query: '');
  final tokens = trimmed.split(RegExp(r'\s+'));
  if (tokens.length < 2) return ParsedSearchIntent(query: trimmed);

  List<String>? types;
  final kept = <String>[];
  for (final token in tokens) {
    final lower = token.toLowerCase();
    if (types == null && _articleKw.contains(lower)) {
      types = const ['article'];
      continue;
    }
    if (types == null && _githubKw.contains(lower)) {
      types = const ['github_repo', 'github_code', 'github_issue', 'github_gist'];
      continue;
    }
    if (types == null && _codeKw.contains(lower)) {
      types = const ['github_code', 'github_gist'];
      continue;
    }
    if (types == null && _issueKw.contains(lower)) {
      types = const ['github_issue'];
      continue;
    }
    kept.add(token);
  }
  return ParsedSearchIntent(query: kept.join(' ').trim(), types: types);
}
