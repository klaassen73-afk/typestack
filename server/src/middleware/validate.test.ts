import { describe, it, expect, vi } from 'vitest';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { validate } from './validate';
import { AppError } from '../lib/errors';

const schema = z.object({ id: z.string().uuid() });

function mockReq(body: unknown): Request {
  const req: Record<string, unknown> = { body };
  return req as unknown as Request;
}

describe('validate middleware', () => {
  it('passes valid body through to next()', () => {
    const req = mockReq({ id: '11111111-2222-3333-4444-555555555555' });
    const next = vi.fn();
    const mw = validate(schema, 'body');
    mw(req, {} as Response, next as NextFunction);
    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]).toHaveLength(0); // no error argument
    expect(req.body).toEqual({ id: '11111111-2222-3333-4444-555555555555' });
  });

  it('throws ValidationError on invalid body', () => {
    const req = mockReq({ id: 'not-a-uuid' });
    const next = vi.fn();
    const mw = validate(schema, 'body');
    expect(() => mw(req, {} as Response, next as NextFunction)).toThrowError(AppError);
    expect(next).not.toHaveBeenCalled();
  });

  it('replaces req.body with the parsed (defaulted/transformed) value', () => {
    const transformingSchema = z.object({
      email: z.string().email().transform((s) => s.toLowerCase()),
    });
    const req = mockReq({ email: 'TEST@EXAMPLE.COM' });
    const next = vi.fn();
    validate(transformingSchema, 'body')(req, {} as Response, next as NextFunction);
    expect((req.body as { email: string }).email).toBe('test@example.com');
  });
});
