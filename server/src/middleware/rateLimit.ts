import { rateLimit } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import type { Request } from 'express';
import { redis } from '../redis/client';

// rate-limit-redis adapter for ioredis. ioredis's `call` is overloaded in ways
// that don't allow a clean string-rest spread, so we cast to a narrower shape.
const callRedis = redis as unknown as {
  call: (...args: string[]) => Promise<unknown>;
};

// rate-limit-redis's SendCommandFn expects Promise<RedisReply>; ioredis returns
// Promise<unknown>. The reply types match in practice — cast to the lib's shape.
type RedisReply = string | number | string[] | number[];
const sendCommand = (...args: string[]): Promise<RedisReply> =>
  callRedis.call(...args) as Promise<RedisReply>;

// 100 requests per minute per IP on auth routes.
export const authRateLimit = rateLimit({
  store: new RedisStore({ sendCommand, prefix: 'rl:auth:' }),
  windowMs: 60_000,
  limit: 100,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: { code: 'RATE_LIMITED', message: 'Too many auth requests' } },
});

// 1000 requests per minute per authenticated user (falls back to IP if anonymous).
export const generalRateLimit = rateLimit({
  store: new RedisStore({ sendCommand, prefix: 'rl:gen:' }),
  windowMs: 60_000,
  limit: 1000,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req: Request) => req.user?.id || req.ip || 'anonymous',
  message: { error: { code: 'RATE_LIMITED', message: 'Too many requests' } },
});
