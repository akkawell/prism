import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';

export type OAuthProvider = 'google' | 'apple';

export interface VerifiedOidcIdentity {
  provider: OAuthProvider;
  sub: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  avatarUrl: string | null;
}

const GOOGLE_JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const APPLE_JWKS = createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys'));

export function parseCsvEnv(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function asBoolClaim(claim: unknown): boolean {
  return claim === true || claim === 'true';
}

export async function verifyGoogleIdToken(
  idToken: string,
  allowedClientIds: string[]
): Promise<VerifiedOidcIdentity> {
  if (allowedClientIds.length === 0) {
    throw new Error('GOOGLE_CLIENT_IDS is not configured on the server');
  }

  const { payload } = await jwtVerify(idToken, GOOGLE_JWKS, {
    issuer: ['https://accounts.google.com', 'accounts.google.com'],
    audience: allowedClientIds,
  });

  return mapPayload('google', payload);
}

export async function verifyAppleIdToken(
  idToken: string,
  allowedClientIds: string[]
): Promise<VerifiedOidcIdentity> {
  if (allowedClientIds.length === 0) {
    throw new Error('APPLE_CLIENT_IDS is not configured on the server');
  }

  const { payload } = await jwtVerify(idToken, APPLE_JWKS, {
    issuer: 'https://appleid.apple.com',
    audience: allowedClientIds,
  });

  return mapPayload('apple', payload);
}

function mapPayload(provider: OAuthProvider, payload: JWTPayload): VerifiedOidcIdentity {
  if (!payload.sub) {
    throw new Error(`Missing subject claim in ${provider} ID token`);
  }

  const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : null;
  const emailVerified = asBoolClaim(payload.email_verified);
  const name = typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : null;
  const avatarUrl = typeof payload.picture === 'string' ? payload.picture : null;

  return {
    provider,
    sub: payload.sub,
    email,
    emailVerified,
    name,
    avatarUrl,
  };
}
