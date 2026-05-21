import { Request, Response } from 'express';
import * as authService from '../services/auth';
import { getUserById, markUserOnboarded } from '../models/user';
import { NotFoundError } from '../lib/errors';
import type { LoginInput, RefreshInput, LogoutInput } from '../validators/auth';

export async function loginHandler(req: Request, res: Response): Promise<void> {
  const input = req.body as LoginInput;
  const result = await authService.login({
    email: input.email,
    password: input.password,
    machineId: input.machineId,
    userAgent: req.header('User-Agent') ?? undefined,
    ipAddress: req.ip ?? undefined,
  });
  res.json(result);
}

export async function refreshHandler(req: Request, res: Response): Promise<void> {
  const input = req.body as RefreshInput;
  const result = await authService.refresh({
    refreshToken: input.refreshToken,
    machineId: input.machineId,
    userAgent: req.header('User-Agent') ?? undefined,
    ipAddress: req.ip ?? undefined,
  });
  res.json(result);
}

export async function logoutHandler(req: Request, res: Response): Promise<void> {
  const input = req.body as LogoutInput;
  await authService.logout({ refreshToken: input.refreshToken });
  res.json({ success: true });
}

export async function meHandler(req: Request, res: Response): Promise<void> {
  const user = await getUserById(req.user!.id);
  if (!user) throw new NotFoundError('User');
  res.json(user);
}

export async function markOnboardedHandler(req: Request, res: Response): Promise<void> {
  const user = await markUserOnboarded(req.user!.id);
  if (!user) throw new NotFoundError('User');
  res.json(user);
}
