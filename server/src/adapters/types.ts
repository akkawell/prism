import type { Env } from '../env';
import type { BookmarkType } from '../utils/url';

export interface EnrichResult {
  title?: string;
  description?: string;
  type?: BookmarkType;
  meta?: Record<string, unknown>;
  faviconUrl?: string | null;
  coverUrl?: string | null;
  snapshotContent?: string | null;
  snapshotFormat?: 'html' | 'markdown' | null;
  snapshotExcerpt?: string;
  suggestedTopics?: string[];
  status: 'ok' | 'failed';
}

export interface LinkAdapter {
  name: string;
  match(url: URL): boolean;
  enrich(url: URL, env: Env): Promise<EnrichResult>;
}
