export interface Env {
  DB: D1Database;
  BUCKET: R2Bucket;
  AI?: Ai;
  ASSETS?: Fetcher;
  JWT_SECRET: string;
  DEV_AUTH_BYPASS?: string;
  GOOGLE_CLIENT_IDS?: string;
  APPLE_CLIENT_IDS?: string;
  ALLOWED_EMAILS?: string;
  GITHUB_TOKEN?: string;
  AI_MODEL?: string;
  AI_FALLBACK_MODEL?: string;
  AI_DAILY_LIMIT?: string;
  AI_BASE_URL?: string;
  AI_API_KEY?: string;
}

export interface AuthUser {
  id: string;
  email: string | null;
  displayName: string;
  avatarUrl: string | null;
}

export type AppVariables = {
  user: AuthUser;
};

export type AppEnv = {
  Bindings: Env;
  Variables: AppVariables;
};
