import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().email().max(320).transform((s) => s.toLowerCase()),
  password: z.string().min(1).max(256),
  machineId: z.string().min(1).max(255),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(16).max(1024),
  machineId: z.string().min(1).max(255),
});

export const logoutSchema = z.object({
  refreshToken: z.string().min(16).max(1024),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RefreshInput = z.infer<typeof refreshSchema>;
export type LogoutInput = z.infer<typeof logoutSchema>;
