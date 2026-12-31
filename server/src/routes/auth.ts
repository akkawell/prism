import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppEnv, AuthUser } from '../env';
import {
  ACCESS_COOKIE_NAME,
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_COOKIE_NAME,
  REFRESH_TOKEN_TTL_MS,
  signAccessToken,
} from '../auth/jwt';
import { requireAuth } from '../auth/middleware';
import {
  parseCsvEnv,
  verifyAppleIdToken,
  verifyGoogleIdToken,
  type OAuthProvider,
  type VerifiedOidcIdentity,
} from '../auth/oidc';
import { randomTokenHex, sha256Hex, uuidv7 } from '../utils/id';

const authRoutes = new Hono<AppEnv>();

async function createDeviceSessionTokens(
  env: AppEnv['Bindings'],
  user: AuthUser,
  deviceName: string,
  platform: string
) {
  const now = Date.now();
  const refreshToken = randomTokenHex(32);
  const refreshHash = await sha256Hex(refreshToken);
  const sessionId = uuidv7();
  const expiresAt = now + REFRESH_TOKEN_TTL_MS;

  await env.DB.prepare(
    `INSERT INTO sessions (id, user_id, device_name, platform, refresh_token_hash, expires_at, last_seen_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(sessionId, user.id, deviceName.slice(0, 80), platform.slice(0, 20), refreshHash, expiresAt, now, now)
    .run();

  const access = await signAccessToken(env.JWT_SECRET, user);

  return {
    user,
    sessionId,
    accessToken: access.token,
    refreshToken,
    expiresAt: access.expiresAt,
  };
}

async function issueSession(
  c: {
    env: AppEnv['Bindings'];
    req: { url: string; header(name: string): string | undefined };
    header: (name: string, value: string, opts?: { append?: boolean }) => void;
  },
  user: AuthUser,
  deviceName: string,
  platform: string
) {
  const session = await createDeviceSessionTokens(c.env, user, deviceName, platform);

  const isHttps = c.req.url.startsWith('https://');
  setCookie(c as never, ACCESS_COOKIE_NAME, session.accessToken, {
    httpOnly: true,
    secure: isHttps,
    sameSite: 'Lax',
    path: '/',
    maxAge: ACCESS_TOKEN_TTL_SECONDS,
  });
  setCookie(c as never, REFRESH_COOKIE_NAME, session.refreshToken, {
    httpOnly: true,
    secure: isHttps,
    sameSite: 'Lax',
    path: '/api/auth',
    maxAge: Math.floor(REFRESH_TOKEN_TTL_MS / 1000),
  });

  return session;
}

function isEmailAllowed(env: AppEnv['Bindings'], email: string | null): boolean {
  const allowed = parseCsvEnv(env.ALLOWED_EMAILS).map((e) => e.toLowerCase());
  if (allowed.length === 0) return true;
  if (!email) return false;
  return allowed.includes(email.toLowerCase());
}

async function verifyProviderToken(
  env: AppEnv['Bindings'],
  provider: OAuthProvider,
  idToken: string
): Promise<VerifiedOidcIdentity> {
  if (provider === 'google') {
    return verifyGoogleIdToken(idToken, parseCsvEnv(env.GOOGLE_CLIENT_IDS));
  }
  return verifyAppleIdToken(idToken, parseCsvEnv(env.APPLE_CLIENT_IDS));
}

authRoutes.get('/config', (c) => {
  return c.json({
    googleClientIds: parseCsvEnv(c.env.GOOGLE_CLIENT_IDS),
    appleClientIds: parseCsvEnv(c.env.APPLE_CLIENT_IDS),
    devLoginEnabled: c.env.DEV_AUTH_BYPASS === 'true',
  });
});

authRoutes.post('/dev', async (c) => {
  if (c.env.DEV_AUTH_BYPASS !== 'true') {
    return c.json({ error: 'Dev login is disabled' }, 403);
  }

  const body = (await c.req.json().catch(() => ({}))) as {
    deviceName?: string;
    platform?: string;
  };

  const now = Date.now();
  const devEmail = 'dev@localhost';
  let row = await c.env.DB.prepare(
    'SELECT id, email, display_name, avatar_url FROM users WHERE email = ?'
  )
    .bind(devEmail)
    .first<{ id: string; email: string | null; display_name: string; avatar_url: string | null }>();

  if (!row) {
    const id = uuidv7();
    await c.env.DB.prepare(
      'INSERT INTO users (id, email, display_name, avatar_url, created_at, updated_at) VALUES (?, ?, ?, NULL, ?, ?)'
    )
      .bind(id, devEmail, 'Local Dev User', now, now)
      .run();
    row = { id, email: devEmail, display_name: 'Local Dev User', avatar_url: null };
  }

  const user: AuthUser = {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
  };

  const session = await issueSession(
    c,
    user,
    body.deviceName || 'Local Browser',
    body.platform || 'web'
  );
  return c.json(session);
});

authRoutes.post('/oauth/:provider', async (c) => {
  const providerParam = c.req.param('provider');
  if (providerParam !== 'google' && providerParam !== 'apple') {
    return c.json({ error: 'Unsupported OAuth provider' }, 400);
  }
  const provider: OAuthProvider = providerParam;

  const body = (await c.req.json().catch(() => ({}))) as {
    idToken?: string;
    fullName?: string;
    deviceName?: string;
    platform?: string;
  };

  if (!body.idToken) {
    return c.json({ error: 'idToken is required' }, 400);
  }

  let identity: VerifiedOidcIdentity;
  try {
    identity = await verifyProviderToken(c.env, provider, body.idToken);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : 'OAuth verification failed' }, 401);
  }

  const now = Date.now();

  // 1. Check existing linked OAuth account first (allows Private Relay emails already linked)
  const linked = await c.env.DB.prepare(
    `SELECT u.id, u.email, u.display_name, u.avatar_url
     FROM oauth_accounts oa
     JOIN users u ON u.id = oa.user_id
     WHERE oa.provider = ? AND oa.provider_user_id = ?`
  )
    .bind(provider, identity.sub)
    .first<{ id: string; email: string | null; display_name: string; avatar_url: string | null }>();

  let user: AuthUser;

  if (linked) {
    // Apple only provides fullName on first authorization; save if still empty
    const nextName =
      linked.display_name || body.fullName?.trim() || identity.name || linked.email || 'User';
    if (!linked.display_name && nextName !== linked.display_name) {
      await c.env.DB.prepare('UPDATE users SET display_name = ?, updated_at = ? WHERE id = ?')
        .bind(nextName, now, linked.id)
        .run();
    }
    user = {
      id: linked.id,
      email: linked.email,
      displayName: nextName,
      avatarUrl: linked.avatar_url ?? identity.avatarUrl,
    };
  } else {
    if (!isEmailAllowed(c.env, identity.email)) {
      return c.json({ error: 'This account is not in the allowed whitelist' }, 403);
    }

    // 2. Auto-link by verified matching email if one already exists
    let existingUser:
      | { id: string; email: string | null; display_name: string; avatar_url: string | null }
      | null = null;

    if (identity.email && identity.emailVerified) {
      existingUser = await c.env.DB.prepare(
        'SELECT id, email, display_name, avatar_url FROM users WHERE email = ?'
      )
        .bind(identity.email)
        .first<{ id: string; email: string | null; display_name: string; avatar_url: string | null }>();
    }

    const displayName =
      body.fullName?.trim() ||
      identity.name ||
      identity.email?.split('@')[0] ||
      (provider === 'apple' ? 'Apple User' : 'Google User');

    if (existingUser) {
      user = {
        id: existingUser.id,
        email: existingUser.email,
        displayName: existingUser.display_name || displayName,
        avatarUrl: existingUser.avatar_url ?? identity.avatarUrl,
      };
    } else {
      const userId = uuidv7();
      await c.env.DB.prepare(
        `INSERT INTO users (id, email, display_name, avatar_url, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
        .bind(userId, identity.email, displayName, identity.avatarUrl, now, now)
        .run();

      user = {
        id: userId,
        email: identity.email,
        displayName,
        avatarUrl: identity.avatarUrl,
      };
    }

    await c.env.DB.prepare(
      `INSERT INTO oauth_accounts (id, user_id, provider, provider_user_id, email, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
      .bind(uuidv7(), user.id, provider, identity.sub, identity.email, now)
      .run();
  }

  const session = await issueSession(
    c,
    user,
    body.deviceName || `${provider} device`,
    body.platform || 'unknown'
  );
  return c.json(session);
});

authRoutes.post('/refresh', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { refreshToken?: string };
  const refreshToken = body.refreshToken || getCookie(c, REFRESH_COOKIE_NAME);
  if (!refreshToken) {
    return c.json({ error: 'Refresh token required' }, 401);
  }

  const oldHash = await sha256Hex(refreshToken);
  const now = Date.now();

  const row = await c.env.DB.prepare(
    `SELECT s.id AS session_id, s.expires_at, u.id, u.email, u.display_name, u.avatar_url
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.refresh_token_hash = ?`
  )
    .bind(oldHash)
    .first<{
      session_id: string;
      expires_at: number;
      id: string;
      email: string | null;
      display_name: string;
      avatar_url: string | null;
    }>();

  if (!row || row.expires_at < now) {
    if (row) {
      await c.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(row.session_id).run();
    }
    return c.json({ error: 'Invalid or expired refresh token' }, 401);
  }

  const newRefreshToken = randomTokenHex(32);
  const newHash = await sha256Hex(newRefreshToken);
  const expiresAt = now + REFRESH_TOKEN_TTL_MS;

  await c.env.DB.prepare(
    'UPDATE sessions SET refresh_token_hash = ?, expires_at = ?, last_seen_at = ? WHERE id = ?'
  )
    .bind(newHash, expiresAt, now, row.session_id)
    .run();

  const user: AuthUser = {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
  };
  const access = await signAccessToken(c.env.JWT_SECRET, user);

  const isHttps = c.req.url.startsWith('https://');
  setCookie(c, ACCESS_COOKIE_NAME, access.token, {
    httpOnly: true,
    secure: isHttps,
    sameSite: 'Lax',
    path: '/',
    maxAge: ACCESS_TOKEN_TTL_SECONDS,
  });
  setCookie(c, REFRESH_COOKIE_NAME, newRefreshToken, {
    httpOnly: true,
    secure: isHttps,
    sameSite: 'Lax',
    path: '/api/auth',
    maxAge: Math.floor(REFRESH_TOKEN_TTL_MS / 1000),
  });

  return c.json({
    user,
    sessionId: row.session_id,
    accessToken: access.token,
    refreshToken: newRefreshToken,
    expiresAt: access.expiresAt,
  });
});

authRoutes.post('/link/:provider', requireAuth, async (c) => {
  const providerParam = c.req.param('provider');
  if (providerParam !== 'google' && providerParam !== 'apple') {
    return c.json({ error: 'Unsupported OAuth provider' }, 400);
  }
  const provider: OAuthProvider = providerParam;
  const user = c.get('user');

  const body = (await c.req.json().catch(() => ({}))) as { idToken?: string };
  if (!body.idToken) {
    return c.json({ error: 'idToken is required' }, 400);
  }

  let identity: VerifiedOidcIdentity;
  try {
    identity = await verifyProviderToken(c.env, provider, body.idToken);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : 'OAuth verification failed' }, 401);
  }

  const existing = await c.env.DB.prepare(
    'SELECT user_id FROM oauth_accounts WHERE provider = ? AND provider_user_id = ?'
  )
    .bind(provider, identity.sub)
    .first<{ user_id: string }>();

  if (existing && existing.user_id !== user.id) {
    return c.json({ error: 'This OAuth account is already linked to another user' }, 409);
  }

  if (!existing) {
    await c.env.DB.prepare(
      `INSERT INTO oauth_accounts (id, user_id, provider, provider_user_id, email, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
      .bind(uuidv7(), user.id, provider, identity.sub, identity.email, Date.now())
      .run();
  }

  return c.json({ ok: true, provider, email: identity.email });
});

authRoutes.get('/me', requireAuth, async (c) => {
  const user = c.get('user');
  const [userRow, accounts] = await Promise.all([
    c.env.DB.prepare('SELECT id, email, display_name, avatar_url, created_at FROM users WHERE id = ?')
      .bind(user.id)
      .first<{
        id: string;
        email: string | null;
        display_name: string;
        avatar_url: string | null;
        created_at: number;
      }>(),
    c.env.DB.prepare(
      'SELECT id, provider, email, created_at FROM oauth_accounts WHERE user_id = ? ORDER BY created_at ASC'
    )
      .bind(user.id)
      .all<{ id: string; provider: string; email: string | null; created_at: number }>(),
  ]);

  if (!userRow) {
    return c.json({ error: 'User not found' }, 404);
  }

  return c.json({
    user: {
      id: userRow.id,
      email: userRow.email,
      displayName: userRow.display_name,
      avatarUrl: userRow.avatar_url,
      createdAt: userRow.created_at,
    },
    linkedAccounts: accounts.results,
  });
});

authRoutes.get('/sessions', requireAuth, async (c) => {
  const user = c.get('user');
  const rows = await c.env.DB.prepare(
    `SELECT id, device_name, platform, last_seen_at, created_at, expires_at
     FROM sessions
     WHERE user_id = ?
     ORDER BY last_seen_at DESC`
  )
    .bind(user.id)
    .all<{
      id: string;
      device_name: string;
      platform: string;
      last_seen_at: number;
      created_at: number;
      expires_at: number;
    }>();

  return c.json({
    sessions: rows.results.map((r) => ({
      id: r.id,
      deviceName: r.device_name,
      platform: r.platform,
      lastSeenAt: r.last_seen_at,
      createdAt: r.created_at,
      expiresAt: r.expires_at,
    })),
  });
});

authRoutes.delete('/sessions/:id', requireAuth, async (c) => {
  const user = c.get('user');
  const sessionId = c.req.param('id');
  await c.env.DB.prepare('DELETE FROM sessions WHERE id = ? AND user_id = ?')
    .bind(sessionId, user.id)
    .run();
  return c.json({ ok: true });
});

authRoutes.post('/logout', async (c) => {
  const refreshToken = getCookie(c, REFRESH_COOKIE_NAME);
  if (refreshToken) {
    const hash = await sha256Hex(refreshToken);
    await c.env.DB.prepare('DELETE FROM sessions WHERE refresh_token_hash = ?').bind(hash).run();
  }
  deleteCookie(c, ACCESS_COOKIE_NAME, { path: '/' });
  deleteCookie(c, REFRESH_COOKIE_NAME, { path: '/api/auth' });
  return c.json({ ok: true });
});

export default authRoutes;
