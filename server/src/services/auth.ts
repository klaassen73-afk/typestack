import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { query, withTransaction } from '../db/pool';
import { env } from '../config/env';
import { UnauthorizedError } from '../lib/errors';

interface UserRow {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'user';
  password_hash: string;
}

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'user';
}

export interface AuthResult {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;        // seconds until access token expires
  refreshExpiresIn: number; // seconds until refresh token expires
  user: PublicUser;
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function generateRefreshToken(): string {
  // 256 bits of entropy, base64url-encoded.
  return crypto.randomBytes(32).toString('base64url');
}

function signAccessToken(user: PublicUser, machineId: string): string {
  const payload = { sub: user.id, role: user.role, machineId };
  const options: SignOptions = { expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'] };
  return jwt.sign(payload, env.JWT_SECRET, options);
}

function durationToSeconds(s: string): number {
  const match = s.match(/^(\d+)([smhdwy])$/);
  if (!match) {
    const n = parseInt(s, 10);
    return Number.isFinite(n) ? n : 0;
  }
  const value = parseInt(match[1], 10);
  const unit = match[2];
  const mult: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400, w: 86400 * 7, y: 86400 * 365 };
  return value * (mult[unit] ?? 0);
}

const ACCESS_EXPIRES_SECONDS = durationToSeconds(env.JWT_EXPIRES_IN);
const REFRESH_EXPIRES_SECONDS = durationToSeconds(env.JWT_REFRESH_EXPIRES_IN);

// Dummy bcrypt hash used to keep login response time roughly constant when
// the email is not found — avoids leaking which emails are registered.
const TIMING_DUMMY_HASH = '$2b$12$0000000000000000000000.0000000000000000000000000000000000';

export async function login(input: {
  email: string;
  password: string;
  machineId: string;
  userAgent?: string;
  ipAddress?: string;
}): Promise<AuthResult> {
  const { rows } = await query<UserRow>(
    'SELECT id, email, name, role, password_hash FROM users WHERE email = $1',
    [input.email.toLowerCase()],
  );
  if (rows.length === 0) {
    await bcrypt.compare(input.password, TIMING_DUMMY_HASH).catch(() => false);
    throw new UnauthorizedError('Invalid email or password');
  }
  const row = rows[0];
  const ok = await bcrypt.compare(input.password, row.password_hash);
  if (!ok) throw new UnauthorizedError('Invalid email or password');

  return issueTokens(
    { id: row.id, email: row.email, name: row.name, role: row.role },
    input.machineId,
    input.userAgent,
    input.ipAddress,
  );
}

async function issueTokens(
  user: PublicUser,
  machineId: string,
  userAgent?: string,
  ipAddress?: string,
): Promise<AuthResult> {
  const refreshToken = generateRefreshToken();
  const refreshHash = hashToken(refreshToken);
  const expiresAt = new Date(Date.now() + REFRESH_EXPIRES_SECONDS * 1000);

  await query(
    `INSERT INTO refresh_tokens (user_id, machine_id, token_hash, user_agent, ip_address, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [user.id, machineId, refreshHash, userAgent ?? null, ipAddress ?? null, expiresAt],
  );

  await query('UPDATE users SET last_seen_at = now() WHERE id = $1', [user.id]);

  const accessToken = signAccessToken(user, machineId);
  return {
    accessToken,
    refreshToken,
    expiresIn: ACCESS_EXPIRES_SECONDS,
    refreshExpiresIn: REFRESH_EXPIRES_SECONDS,
    user,
  };
}

export async function refresh(input: {
  refreshToken: string;
  machineId: string;
  userAgent?: string;
  ipAddress?: string;
}): Promise<AuthResult> {
  const refreshHash = hashToken(input.refreshToken);

  // Validate outside the rotation transaction so that defensive revokes
  // (on machine mismatch) commit even when we throw.
  const { rows: validateRows } = await query<{
    id: string;
    user_id: string;
    machine_id: string;
    expires_at: Date;
    revoked_at: Date | null;
  }>(
    `SELECT id, user_id, machine_id, expires_at, revoked_at
     FROM refresh_tokens
     WHERE token_hash = $1`,
    [refreshHash],
  );
  if (validateRows.length === 0) throw new UnauthorizedError('Invalid refresh token');
  const token = validateRows[0];
  if (token.revoked_at) throw new UnauthorizedError('Refresh token revoked');
  if (token.expires_at <= new Date()) throw new UnauthorizedError('Refresh token expired');
  if (token.machine_id !== input.machineId) {
    // Machine mismatch — possible token theft. Revoke defensively (committed).
    await query('UPDATE refresh_tokens SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL', [token.id]);
    throw new UnauthorizedError('Machine mismatch');
  }

  // Rotate atomically: re-lock the row, revoke it, issue a new one.
  return withTransaction(async (client) => {
    const { rows } = await client.query<{ revoked_at: Date | null }>(
      'SELECT revoked_at FROM refresh_tokens WHERE id = $1 FOR UPDATE',
      [token.id],
    );
    if (rows.length === 0 || rows[0].revoked_at) {
      // Concurrent rotation or logout invalidated the token between validation and lock.
      throw new UnauthorizedError('Refresh token already used');
    }

    await client.query(
      'UPDATE refresh_tokens SET revoked_at = now(), last_used_at = now() WHERE id = $1',
      [token.id],
    );

    const { rows: userRows } = await client.query<{
      id: string;
      email: string;
      name: string;
      role: 'admin' | 'user';
    }>(
      'SELECT id, email, name, role FROM users WHERE id = $1',
      [token.user_id],
    );
    if (userRows.length === 0) throw new UnauthorizedError('User no longer exists');
    const user = userRows[0];

    const newRefresh = generateRefreshToken();
    const newHash = hashToken(newRefresh);
    const expiresAt = new Date(Date.now() + REFRESH_EXPIRES_SECONDS * 1000);
    await client.query(
      `INSERT INTO refresh_tokens (user_id, machine_id, token_hash, user_agent, ip_address, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [user.id, input.machineId, newHash, input.userAgent ?? null, input.ipAddress ?? null, expiresAt],
    );

    await client.query('UPDATE users SET last_seen_at = now() WHERE id = $1', [user.id]);

    const accessToken = signAccessToken(user, input.machineId);
    return {
      accessToken,
      refreshToken: newRefresh,
      expiresIn: ACCESS_EXPIRES_SECONDS,
      refreshExpiresIn: REFRESH_EXPIRES_SECONDS,
      user,
    };
  });
}

export async function logout(input: { refreshToken: string }): Promise<void> {
  const refreshHash = hashToken(input.refreshToken);
  await query(
    'UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL',
    [refreshHash],
  );
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, env.BCRYPT_ROUNDS);
}
