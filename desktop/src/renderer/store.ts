import { useEffect } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ActivationState, AuthTokens, PublicUser } from '@shared/types';

export type ThemePreference = 'system' | 'light' | 'dark';
export type AccentColor =
  | 'blue'
  | 'purple'
  | 'pink'
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'graphite';

export const ACCENT_OPTIONS: { id: AccentColor; label: string; hex: string }[] = [
  { id: 'blue',     label: 'Blue',     hex: '#3b82f6' },
  { id: 'purple',   label: 'Purple',   hex: '#a855f7' },
  { id: 'pink',     label: 'Pink',     hex: '#ec4899' },
  { id: 'red',      label: 'Red',      hex: '#ef4444' },
  { id: 'orange',   label: 'Orange',   hex: '#f97316' },
  { id: 'yellow',   label: 'Yellow',   hex: '#eab308' },
  { id: 'green',    label: 'Green',    hex: '#22c55e' },
  { id: 'graphite', label: 'Graphite', hex: '#71717a' },
];

interface AppState {
  accessToken: string | null;
  refreshToken: string | null;
  user: PublicUser | null;
  machineId: string;
  serverUrl: string;
  activationState: ActivationState | null;
  themePreference: ThemePreference;
  accent: AccentColor;
  setSession: (tokens: AuthTokens) => void;
  clearSession: () => void;
  setTokens: (t: { accessToken: string; refreshToken: string }) => void;
  setActivationState: (state: ActivationState) => void;
  setServerUrl: (url: string) => void;
  setThemePreference: (p: ThemePreference) => void;
  setAccent: (a: AccentColor) => void;
}

function makeMachineId(): string {
  const stored = localStorage.getItem('typestack.desktop.machineId');
  if (stored) return stored;
  const id = `desktop-${crypto.randomUUID()}`;
  localStorage.setItem('typestack.desktop.machineId', id);
  return id;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      accessToken: null,
      refreshToken: null,
      user: null,
      machineId: makeMachineId(),
      serverUrl: 'https://api.xxxspeedxxx.com/api',
      activationState: null,
      themePreference: 'system',
      accent: 'blue',
      setSession: (tokens) =>
        set({
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          user: tokens.user,
        }),
      clearSession: () => set({ accessToken: null, refreshToken: null, user: null }),
      setTokens: (t) => set(t),
      setActivationState: (state) => set({ activationState: state }),
      setServerUrl: (url) => set({ serverUrl: url }),
      setThemePreference: (p) => set({ themePreference: p }),
      setAccent: (a) => set({ accent: a }),
    }),
    {
      name: 'typestack-desktop',
      partialize: (s) => ({
        accessToken: s.accessToken,
        refreshToken: s.refreshToken,
        user: s.user,
        machineId: s.machineId,
        serverUrl: s.serverUrl,
        themePreference: s.themePreference,
        accent: s.accent,
      }),
    },
  ),
);

function resolveTheme(preference: ThemePreference): 'light' | 'dark' {
  if (preference === 'system') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return preference;
}

export function useApplyTheme(): void {
  const preference = useAppStore((s) => s.themePreference);
  const accent = useAppStore((s) => s.accent);
  useEffect(() => {
    const apply = (): void => {
      const t = resolveTheme(preference);
      document.documentElement.classList.toggle('dark', t === 'dark');
      document.documentElement.dataset.accent = accent;
    };
    apply();
    if (preference !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [preference, accent]);
}
