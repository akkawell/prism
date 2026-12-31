import { describe, expect, it } from 'vitest';
import { prepareFtsText, stripMarkdownForSearch, toSafeFtsQuery } from '../src/utils/fts';

describe('CJK + English FTS5 helper', () => {
  it('pads CJK characters with spaces for unicode61 tokenizer', () => {
    expect(prepareFtsText('个人书签Cloudflare工具')).toBe('个 人 书 签 Cloudflare 工 具');
  });

  it('converts mixed Chinese and English queries into safe FTS5 MATCH clauses', () => {
    const q = toSafeFtsQuery('书签 cloudflare');
    expect(q).toBe('"书 签" "cloudflare"*');
  });

  it('sanitizes special FTS5 operators without throwing syntax errors', () => {
    expect(toSafeFtsQuery('c++ "test":(foo-bar)*')).toBe('"c"* "test"* "foo"* "bar"*');
    expect(toSafeFtsQuery('   ')).toBe('');
  });

  it('strips markdown formatting for clean search excerpt', () => {
    const md = '# Hello\n\n![img](./a.png)\nCheck [docs](https://example.com) and `wrangler dev`.';
    expect(stripMarkdownForSearch(md)).toBe('Hello img Check docs and wrangler dev .');
  });
});
