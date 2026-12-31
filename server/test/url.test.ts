import { describe, expect, it } from 'vitest';
import {
  classifyUrlType,
  extractUrlFromInput,
  normalizeBookmarkUrl,
} from '../src/utils/url';
import { rewriteReadmeRelativeUrls } from '../src/adapters/github';

describe('URL extraction and normalization', () => {
  it('extracts URL from messy WeChat/Xiaohongshu share text', () => {
    const raw =
      '【强烈推荐】来看看这个超好用的框架 https://github.com/honojs/hono?utm_source=wechat&spm=a1.b2。点击打开！';
    expect(extractUrlFromInput(raw)).toBe(
      'https://github.com/honojs/hono?utm_source=wechat&spm=a1.b2'
    );
    const norm = normalizeBookmarkUrl(raw);
    expect(norm.canonicalUrl).toBe('https://github.com/honojs/hono');
    expect(norm.domain).toBe('github.com');
    expect(norm.type).toBe('github_repo');
  });

  it('preserves GitHub code line-number anchors and classifies correctly', () => {
    const raw = 'https://github.com/honojs/hono/blob/main/src/hono.ts?utm_medium=share#L10-L25';
    const norm = normalizeBookmarkUrl(raw);
    expect(norm.canonicalUrl).toBe('https://github.com/honojs/hono/blob/main/src/hono.ts#L10-L25');
    expect(norm.type).toBe('github_code');
  });

  it('preserves issue comment anchor and classifies issue/PR', () => {
    const raw = 'https://github.com/cloudflare/workers-sdk/issues/1234#issuecomment-56789';
    const norm = normalizeBookmarkUrl(raw);
    expect(norm.canonicalUrl).toBe(raw);
    expect(norm.type).toBe('github_issue');
  });

  it('does not misclassify non-repo GitHub pages as repos', () => {
    expect(classifyUrlType(new URL('https://github.com/trending/typescript'))).toBe('article');
    expect(classifyUrlType(new URL('https://github.com/topics/cloudflare'))).toBe('article');
    expect(classifyUrlType(new URL('https://github.com/explore'))).toBe('article');
  });

  it('rewrites relative README image and link URLs to raw/blob GitHub URLs', () => {
    const md = [
      '![Logo](./assets/logo.png)',
      '<img src="docs/demo.gif" width="400" />',
      'Read the [Guide](./docs/guide.md) or visit [Site](https://hono.dev).',
    ].join('\n');
    const rewritten = rewriteReadmeRelativeUrls(md, 'honojs', 'hono', 'main');
    expect(rewritten).toContain('https://raw.githubusercontent.com/honojs/hono/main/assets/logo.png');
    expect(rewritten).toContain('https://raw.githubusercontent.com/honojs/hono/main/docs/demo.gif');
    expect(rewritten).toContain('https://github.com/honojs/hono/blob/main/docs/guide.md');
    expect(rewritten).toContain('https://hono.dev');
  });
});
