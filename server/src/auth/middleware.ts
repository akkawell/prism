import { getCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../env';
import { ACCESS_COOKIE_NAME, verifyAccessToken } from './jwt';

export const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
  const authHeader = c.req.header('Authorization');
  let token: string | undefined;

  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    token = authHeader.slice(7).trim();
  } else {
    token = getCookie(c, ACCESS_COOKIE_NAME);
  }

  if (!token) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const secret = c.env.JWT_SECRET;
  if (!secret) {
    return c.json({ error: 'Server JWT_SECRET not configured' }, 500);
  }

  const user = await verifyAccessToken(secret, token);
  if (!user) {
    return c.json({ error: 'Invalid or expired access token' }, 401);
  }

  c.set('user', user);
  await next();
});
