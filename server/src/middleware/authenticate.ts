import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { UnauthorizedError } from '../lib/errors';
import { query } from '../db/pool';
import type { AccessTokenPayload } from '../types/jwt';

interface UserRow {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'user';
}

export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  // Prefer the Authorization header. Fall back to ?token= so <img src=...>
  // and direct-download URLs (which can't set headers) still authenticate.
  // Short-lived access tokens (15min default) make the query-string exposure
  // acceptable for these routes.
  const header = req.header('Authorization');
  let token: string | null = null;
  if (header && header.startsWith('Bearer ')) {
    token = header.slice('Bearer '.length).trim();
  } else {
    const q = (req.query as { token?: unknown }).token;
    if (typeof q === 'string' && q.length > 0) token = q;
  }
  if (!token) throw new UnauthorizedError('Missing or malformed Authorization');

  let payload: AccessTokenPayload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET) as AccessTokenPayload;
  } catch {
    throw new UnauthorizedError('Invalid or expired token');
  }

  const { rows } = await query<UserRow>(
    'SELECT id, email, name, role FROM users WHERE id = $1',
    [payload.sub],
  );
  if (rows.length === 0) throw new UnauthorizedError('User no longer exists');

  req.user = rows[0];
  next();
}
