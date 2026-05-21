import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { AppError } from '../lib/errors';
import { env } from '../config/env';

interface ErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId?: string;
    stack?: string;
  };
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _next: NextFunction,
): void {
  const requestId = req.requestId;

  if (err instanceof AppError) {
    const body: ErrorBody = {
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
        requestId,
      },
    };
    res.status(err.statusCode).json(body);
    return;
  }

  if (err instanceof z.ZodError) {
    const body: ErrorBody = {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: err.flatten(),
        requestId,
      },
    };
    res.status(400).json(body);
    return;
  }

  // eslint-disable-next-line no-console
  console.error(`[error ${requestId}]`, err);

  const isProd = env.NODE_ENV === 'production';
  const message = isProd
    ? 'Internal server error'
    : err instanceof Error
      ? err.message
      : String(err);

  const body: ErrorBody = {
    error: {
      code: 'INTERNAL_ERROR',
      message,
      requestId,
    },
  };
  if (!isProd && err instanceof Error && err.stack) {
    body.error.stack = err.stack;
  }
  res.status(500).json(body);
}

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: 'Route not found',
    },
  });
}
