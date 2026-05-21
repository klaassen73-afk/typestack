import { Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';

export function requestId(req: Request, res: Response, next: NextFunction): void {
  const existing = req.header('X-Request-Id');
  const id = existing || crypto.randomUUID();
  req.requestId = id;
  res.setHeader('X-Request-Id', id);
  next();
}
