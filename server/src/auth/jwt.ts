import { SignJWT, jwtVerify } from 'jose';
import type { AuthUser } from '../env';

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60; // 15 minutes
export const REFRESH_TOKEN_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 days

export const ACCESS_COOKIE_NAME = 'bm_access';
export const REFRESH_COOKIE_NAME = 'bm_refresh';

function secretKey(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

export async function signAccessToken(
  secret: string,
  user: AuthUser
): Promise<{ token: string; expiresAt: number }> {
  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = nowSec + ACCESS_TOKEN_TTL_SECONDS;

  const token = await new SignJWT({
    email: user.email,
    name: user.displayName,
    avatar: user.avatarUrl,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.id)
    .setIssuedAt(nowSec)
    .setExpirationTime(expSec)
    .sign(secretKey(secret));

  return { token, expiresAt: expSec * 1000 };
}

export async function verifyAccessToken(secret: string, token: string): Promise<AuthUser | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(secret), {
      algorithms: ['HS256'],
    });
    if (!payload.sub) return null;
    return {
      id: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : null,
      displayName: typeof payload.name === 'string' ? payload.name : '',
      avatarUrl: typeof payload.avatar === 'string' ? payload.avatar : null,
    };
  } catch {
    return null;
  }
}
