import { query } from '../db/pool';
import type { PublicUser, UserRole } from '@shared/types';

interface UserRow {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  last_seen_at: Date | null;
  onboarded_at: Date | null;
  created_at: Date;
}

const USER_COLS = 'id, email, name, role, last_seen_at, onboarded_at, created_at';

function rowToUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    lastSeenAt: row.last_seen_at ? row.last_seen_at.toISOString() : null,
    onboardedAt: row.onboarded_at ? row.onboarded_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
  };
}

export async function listUsers(): Promise<PublicUser[]> {
  const { rows } = await query<UserRow>(
    `SELECT ${USER_COLS} FROM users ORDER BY name ASC`,
  );
  return rows.map(rowToUser);
}

export async function getUserById(id: string): Promise<PublicUser | null> {
  const { rows } = await query<UserRow>(
    `SELECT ${USER_COLS} FROM users WHERE id = $1`,
    [id],
  );
  return rows[0] ? rowToUser(rows[0]) : null;
}

export async function getUserByEmail(email: string): Promise<PublicUser | null> {
  const { rows } = await query<UserRow>(
    `SELECT ${USER_COLS} FROM users WHERE email = $1`,
    [email.toLowerCase()],
  );
  return rows[0] ? rowToUser(rows[0]) : null;
}

export async function markUserOnboarded(id: string): Promise<PublicUser | null> {
  const { rows } = await query<UserRow>(
    `UPDATE users SET onboarded_at = now()
     WHERE id = $1 AND onboarded_at IS NULL
     RETURNING ${USER_COLS}`,
    [id],
  );
  if (rows[0]) return rowToUser(rows[0]);
  // Idempotent: if already set, return current value.
  return getUserById(id);
}

export interface CreateUserInput {
  email: string;
  name: string;
  role: UserRole;
  passwordHash: string;
}

export async function insertUser(input: CreateUserInput): Promise<PublicUser> {
  const { rows } = await query<UserRow>(
    `INSERT INTO users (email, name, role, password_hash)
     VALUES ($1, $2, $3, $4)
     RETURNING ${USER_COLS}`,
    [input.email.toLowerCase(), input.name, input.role, input.passwordHash],
  );
  return rowToUser(rows[0]);
}

export interface UpdateUserInput {
  name?: string;
  role?: UserRole;
  passwordHash?: string;
}

export async function updateUser(id: string, input: UpdateUserInput): Promise<PublicUser | null> {
  const set: string[] = [];
  const values: unknown[] = [];
  let p = 0;
  if (input.name !== undefined) {
    set.push(`name = $${++p}`);
    values.push(input.name);
  }
  if (input.role !== undefined) {
    set.push(`role = $${++p}`);
    values.push(input.role);
  }
  if (input.passwordHash !== undefined) {
    set.push(`password_hash = $${++p}`);
    values.push(input.passwordHash);
  }
  if (set.length === 0) return getUserById(id);

  values.push(id);
  const { rows } = await query<UserRow>(
    `UPDATE users SET ${set.join(', ')} WHERE id = $${++p}
     RETURNING ${USER_COLS}`,
    values,
  );
  return rows[0] ? rowToUser(rows[0]) : null;
}

export async function deleteUser(id: string): Promise<boolean> {
  const { rowCount } = await query('DELETE FROM users WHERE id = $1', [id]);
  return (rowCount ?? 0) > 0;
}

export async function countUsers(): Promise<number> {
  const { rows } = await query<{ count: number }>('SELECT count(*)::int AS count FROM users');
  return rows[0]?.count ?? 0;
}

export async function countActiveSessions(): Promise<number> {
  const { rows } = await query<{ count: number }>(
    `SELECT count(DISTINCT user_id)::int AS count
     FROM refresh_tokens
     WHERE revoked_at IS NULL AND expires_at > now()`,
  );
  return rows[0]?.count ?? 0;
}
