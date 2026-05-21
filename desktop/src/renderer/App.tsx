import { useEffect, useMemo, useState } from 'react';
import { ACCENT_OPTIONS, useAppStore, useApplyTheme, type AccentColor, type ThemePreference } from './store';
import {
  activateCollection,
  activateFonts,
  deactivateCollection,
  deactivateFonts,
  getActivationState,
  listCollections,
  listFonts,
  login,
} from './api';
import type { ActivationState, Collection, Font, FontSource } from '@shared/types';

type Tab = 'fonts' | 'collections' | 'active' | 'settings';

const SURFACE = 'bg-zinc-50 dark:bg-zinc-900/40 border border-zinc-200/80 dark:border-zinc-800';
const INPUT =
  'bg-white border border-zinc-200 dark:bg-zinc-950 dark:border-zinc-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent/40 focus:border-accent';
const PRIMARY_BTN =
  'bg-accent text-accent-fg hover:bg-accent-strong text-sm px-3 py-1.5 rounded-full font-medium disabled:opacity-50';

export default function App() {
  useApplyTheme();
  const { accessToken, user } = useAppStore();
  return accessToken && user ? <Panel /> : <LoginView />;
}

function LoginView() {
  const setSession = useAppStore((s) => s.setSession);
  const setServerUrl = useAppStore((s) => s.setServerUrl);
  const [email, setEmail] = useState('admin@typestack.local');
  const [password, setPassword] = useState('');
  const [serverUrlInput, setServerUrlInput] = useState(useAppStore.getState().serverUrl);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void window.typestack.getServerUrl().then((url) => {
      setServerUrlInput(url);
      setServerUrl(url);
    });
  }, [setServerUrl]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setServerUrl(serverUrlInput);
      const tokens = await login(email, password);
      setSession(tokens);
      await window.typestack.setSession({
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        machineId: useAppStore.getState().machineId,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="h-full flex items-center justify-center px-6">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <h1 className="text-4xl font-light tracking-tight">TypeStack</h1>
          <p className="text-zinc-500 text-sm mt-2">Desktop client</p>
        </div>
        <form onSubmit={handleSubmit} className={`space-y-3 ${SURFACE} backdrop-blur-xl rounded-2xl p-6`}>
          <Field label="Server">
            <input value={serverUrlInput} onChange={(e) => setServerUrlInput(e.target.value)} className={INPUT} />
          </Field>
          <Field label="Email">
            <input type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} className={INPUT} />
          </Field>
          <Field label="Password">
            <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} className={INPUT} />
          </Field>
          {error && (
            <p className="text-sm text-red-700 bg-red-50 border border-red-200 dark:text-red-300 dark:bg-red-950/40 dark:border-red-900/50 rounded-lg px-3 py-2">
              {error}
            </p>
          )}
          <button type="submit" disabled={busy} className={`w-full py-2 rounded-full ${PRIMARY_BTN}`}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-xs uppercase tracking-wider text-zinc-500 dark:text-zinc-400">{label}</span>
      <div className="mt-1">{children}</div>
    </label>
  );
}

function Panel() {
  const { user, clearSession, setActivationState, activationState } = useAppStore();
  const [bridge, setBridge] = useState<{ available: boolean } | null>(null);
  const [frontmost, setFrontmost] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('fonts');

  useEffect(() => {
    void getActivationState().then(setActivationState).catch(() => undefined);
    void window.typestack.bridgeStatus().then(setBridge);
    const offState = window.typestack.onActivationState((state: ActivationState) => {
      setActivationState(state);
    });
    const offFront = window.typestack.onFrontmostApp((info) => setFrontmost(info.appName ?? null));
    const offTokens = window.typestack.onTokensRefreshed((t) => useAppStore.getState().setTokens(t));
    return () => {
      offState();
      offFront();
      offTokens();
    };
  }, [setActivationState]);

  const handleSignOut = async () => {
    await window.typestack.setSession(null);
    clearSession();
  };

  const activeCount = activationState?.activeFonts.length ?? 0;

  return (
    <div className="h-full flex flex-col">
      <header className="px-5 py-3 flex items-center justify-between border-b border-zinc-200/60 dark:border-zinc-800/60 bg-white/60 dark:bg-zinc-950/60 backdrop-blur-xl">
        <div>
          <div className="text-[10px] text-zinc-500 uppercase tracking-widest">Signed in</div>
          <div className="text-sm font-medium leading-tight">{user?.email}</div>
        </div>
        <div className="flex items-center gap-3 text-xs">
          {frontmost && <span className="text-zinc-500">App: <span className="text-zinc-700 dark:text-zinc-300">{frontmost}</span></span>}
          <span className="text-zinc-500">
            Bridge:{' '}
            <span className={bridge?.available ? 'text-green-600 dark:text-green-400' : 'text-yellow-600 dark:text-yellow-400'}>
              {bridge?.available ? 'ready' : 'unavailable'}
            </span>
          </span>
          <button onClick={() => window.typestack.syncNow()} className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100">
            Sync
          </button>
          <button onClick={handleSignOut} className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100">
            Sign out
          </button>
        </div>
      </header>

      <nav className="px-5 pt-3 pb-0 flex gap-1 border-b border-zinc-200/60 dark:border-zinc-800/60 bg-white/40 dark:bg-zinc-950/40 backdrop-blur">
        <TabBtn active={tab === 'fonts'} onClick={() => setTab('fonts')}>Fonts</TabBtn>
        <TabBtn active={tab === 'collections'} onClick={() => setTab('collections')}>Collections</TabBtn>
        <TabBtn active={tab === 'active'} onClick={() => setTab('active')}>
          Active <span className="opacity-60 ml-1">({activeCount})</span>
        </TabBtn>
        <div className="flex-1" />
        <TabBtn active={tab === 'settings'} onClick={() => setTab('settings')}>
          <span aria-hidden>⚙</span>
        </TabBtn>
      </nav>

      <main className="flex-1 overflow-hidden">
        {tab === 'fonts' && <FontsTab />}
        {tab === 'collections' && <CollectionsTab frontmost={frontmost} />}
        {tab === 'active' && <ActiveTab />}
        {tab === 'settings' && <SettingsTab />}
      </main>
    </div>
  );
}

function TabBtn({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`px-4 py-2 text-sm rounded-t-md -mb-px border-b-2 transition-colors ${
        active
          ? 'border-accent text-zinc-900 dark:text-zinc-100'
          : 'border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
      }`}
    >
      {children}
    </button>
  );
}

const PAGE_SIZE = 100;

function FontsTab() {
  const { activationState } = useAppStore();
  const [source, setSource] = useState<FontSource | undefined>(undefined);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ data: Font[]; total: number; totalPages: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    listFonts({ page, pageSize: PAGE_SIZE, source, search: search || undefined })
      .then((res) => {
        if (!alive) return;
        setData({ data: res.data, total: res.pagination.total, totalPages: res.pagination.totalPages });
      })
      .catch(() => undefined)
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [page, source, search]);

  const activeIds = useMemo(
    () => new Set(activationState?.activeFonts.map((f) => f.fontId) ?? []),
    [activationState],
  );

  const toggleActive = async (font: Font) => {
    setBusyId(font.id);
    try {
      if (activeIds.has(font.id)) await deactivateFonts([font.id]);
      else await activateFonts([font.id]);
      await window.typestack.syncNow();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="h-full flex flex-col">
      <div className="px-5 py-3 flex gap-2 items-center border-b border-zinc-200/60 dark:border-zinc-800/60">
        <input
          type="search"
          placeholder="Search family…"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          className={`flex-1 ${INPUT} py-1.5`}
        />
        <SourcePill value={source} onChange={setSource} />
        <span className="text-xs text-zinc-500 min-w-[3ch] text-right">
          {loading ? '…' : `${(data?.total ?? 0).toLocaleString()}`}
        </span>
      </div>

      <ul className="flex-1 overflow-y-auto divide-y divide-zinc-200/60 dark:divide-zinc-800/40">
        {(data?.data ?? []).map((f) => {
          const active = activeIds.has(f.id);
          return (
            <li key={f.id} className="flex items-center px-5 py-2.5 hover:bg-zinc-100/60 dark:hover:bg-zinc-900/40">
              <div className="min-w-0 flex-1">
                <div className="text-sm truncate">{f.familyName}</div>
                <div className="text-xs text-zinc-500 truncate">
                  {f.subfamily ?? '—'}
                  <span className="ml-2 uppercase tracking-wider">{f.source}</span>
                  {f.category && <span className="ml-2">{f.category}</span>}
                </div>
              </div>
              <button
                onClick={() => toggleActive(f)}
                disabled={busyId === f.id}
                className={`shrink-0 text-xs px-3 py-1 rounded-full disabled:opacity-50 ${
                  active
                    ? 'bg-accent text-accent-fg hover:bg-accent-strong'
                    : 'bg-zinc-200/70 text-zinc-700 hover:bg-zinc-300 dark:bg-zinc-800/70 dark:text-zinc-300 dark:hover:bg-zinc-700'
                }`}
              >
                {active ? 'Active' : 'Activate'}
              </button>
            </li>
          );
        })}
        {!loading && (data?.data ?? []).length === 0 && (
          <li className="text-sm text-zinc-500 py-8 text-center">No fonts match.</li>
        )}
      </ul>

      {data && data.totalPages > 1 && (
        <div className="border-t border-zinc-200/60 dark:border-zinc-800/60 px-5 py-2 flex items-center justify-center gap-3 text-xs">
          <button
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
            className="px-2 py-1 rounded-md bg-zinc-200/70 dark:bg-zinc-800/70 disabled:opacity-40 hover:bg-zinc-300 dark:hover:bg-zinc-700"
          >
            ←
          </button>
          <span className="text-zinc-500">Page {page} of {data.totalPages.toLocaleString()}</span>
          <button
            disabled={page >= data.totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="px-2 py-1 rounded-md bg-zinc-200/70 dark:bg-zinc-800/70 disabled:opacity-40 hover:bg-zinc-300 dark:hover:bg-zinc-700"
          >
            →
          </button>
        </div>
      )}
    </div>
  );
}

function SourcePill({
  value,
  onChange,
}: {
  value: FontSource | undefined;
  onChange: (v: FontSource | undefined) => void;
}) {
  const opts: { label: string; value: FontSource | undefined }[] = [
    { label: 'All', value: undefined },
    { label: 'Local', value: 'local' },
    { label: 'Google', value: 'google' },
    { label: 'Adobe', value: 'adobe' },
  ];
  return (
    <div className="inline-flex p-0.5 rounded-full bg-zinc-200/70 dark:bg-zinc-800/70">
      {opts.map((o) => (
        <button
          key={String(o.value)}
          onClick={() => onChange(o.value)}
          className={`text-xs px-2.5 py-1 rounded-full transition-colors ${
            value === o.value
              ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-sm'
              : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function CollectionsTab({ frontmost }: { frontmost: string | null }) {
  const [collections, setCollections] = useState<Collection[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const serverUrl = useAppStore((s) => s.serverUrl);
  const accessToken = useAppStore((s) => s.accessToken);

  useEffect(() => {
    void listCollections().then((r) => setCollections(r.data)).catch(() => undefined);
  }, []);

  const handleActivate = async (id: string) => {
    setBusy(id);
    try {
      await activateCollection(id, frontmost ?? undefined);
      await window.typestack.syncNow();
    } finally {
      setBusy(null);
    }
  };

  const handleDeactivate = async (id: string) => {
    setBusy(id);
    try {
      await deactivateCollection(id);
      await window.typestack.syncNow();
    } finally {
      setBusy(null);
    }
  };

  const handleCollect = (id: string) => {
    const qs = new URLSearchParams({ format: 'zip' });
    if (accessToken) qs.set('token', accessToken);
    const url = `${serverUrl}/collections/${id}/export?${qs.toString()}`;
    void window.typestack.openExternal(url);
  };

  return (
    <ul className="h-full overflow-y-auto p-5 space-y-2">
      {collections.length === 0 && (
        <li className="text-sm text-zinc-500 py-6 text-center border border-dashed border-zinc-300 dark:border-zinc-800 rounded-2xl">
          No collections yet — create one from the web dashboard.
        </li>
      )}
      {collections.map((c) => (
        <li key={c.id} className={`${SURFACE} backdrop-blur rounded-2xl px-4 py-3 flex items-center justify-between`}>
          <div className="min-w-0">
            <div className="text-sm font-medium truncate">{c.name}</div>
            <div className="text-xs text-zinc-500">
              {c.fontCount} fonts
              {c.outputProfile && <span className="ml-2 uppercase tracking-wider">{c.outputProfile}</span>}
            </div>
          </div>
          <div className="flex gap-1 shrink-0">
            <button
              onClick={() => handleActivate(c.id)}
              disabled={busy === c.id}
              className="text-xs bg-accent text-accent-fg hover:bg-accent-strong px-3 py-1 rounded-full disabled:opacity-50"
            >
              Activate
            </button>
            <button
              onClick={() => handleDeactivate(c.id)}
              disabled={busy === c.id}
              className="text-xs bg-zinc-200/70 hover:bg-zinc-300 text-zinc-700 dark:bg-zinc-800/70 dark:hover:bg-zinc-700 dark:text-zinc-300 px-3 py-1 rounded-full disabled:opacity-50"
            >
              Off
            </button>
            <button
              onClick={() => handleCollect(c.id)}
              title="Download a zip with all font binaries + manifest.json"
              className="text-xs bg-zinc-200/70 hover:bg-zinc-300 text-zinc-700 dark:bg-zinc-800/70 dark:hover:bg-zinc-700 dark:text-zinc-300 px-3 py-1 rounded-full"
            >
              Collect ⤓
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function ActiveTab() {
  const { activationState } = useAppStore();
  const active = activationState?.activeFonts ?? [];
  const activeNonAdobe = active.filter((f) => f.source !== 'adobe');
  const activeAdobe = active.filter((f) => f.source === 'adobe');

  const deactivateOne = async (fontId: string) => {
    await deactivateFonts([fontId]);
    await window.typestack.syncNow();
  };

  return (
    <div className="h-full overflow-y-auto p-5">
      {active.length === 0 && (
        <p className="text-sm text-zinc-500 py-6 text-center border border-dashed border-zinc-300 dark:border-zinc-800 rounded-2xl">
          No active fonts.
        </p>
      )}
      {activeNonAdobe.length > 0 && (
        <>
          <div className="text-xs uppercase tracking-widest text-zinc-500 mb-2">Local + Google</div>
          <ul className="space-y-1 mb-4">
            {activeNonAdobe.map((f) => (
              <FontRow key={f.fontId} font={f} onDeactivate={() => deactivateOne(f.fontId)} />
            ))}
          </ul>
        </>
      )}
      {activeAdobe.length > 0 && (
        <>
          <div className="text-xs uppercase tracking-widest text-zinc-500 mb-2 mt-2">
            Adobe Fonts <span className="normal-case lowercase tracking-normal">(preview only — not registered with CoreText)</span>
          </div>
          <ul className="space-y-1">
            {activeAdobe.map((f) => (
              <FontRow key={f.fontId} font={f} onDeactivate={() => deactivateOne(f.fontId)} adobe />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function FontRow({
  font,
  onDeactivate,
  adobe,
}: {
  font: { fontId: string; familyName: string; subfamily: string | null };
  onDeactivate: () => void | Promise<void>;
  adobe?: boolean;
}) {
  return (
    <li className={`${SURFACE} rounded-xl px-3 py-2 flex items-center justify-between text-sm`}>
      <div className="min-w-0">
        <span className={`truncate ${adobe ? 'text-zinc-500' : ''}`}>{font.familyName}</span>
        {font.subfamily && <span className="text-zinc-500 ml-2 text-xs">{font.subfamily}</span>}
      </div>
      <button
        onClick={() => void onDeactivate()}
        className="text-xs text-zinc-500 hover:text-red-600 dark:hover:text-red-400 px-2 py-0.5 rounded-full hover:bg-red-500/10"
      >
        Off
      </button>
    </li>
  );
}

function SettingsTab() {
  const { themePreference, setThemePreference, accent, setAccent, serverUrl } = useAppStore();
  return (
    <div className="h-full overflow-y-auto p-6 max-w-md">
      <h2 className="text-2xl font-light tracking-tight mb-6">Settings</h2>

      <SettingsSection title="Appearance">
        <Segment<ThemePreference>
          value={themePreference}
          onChange={setThemePreference}
          options={[
            { value: 'system', label: 'Auto', icon: '◐' },
            { value: 'light',  label: 'Light', icon: '☀' },
            { value: 'dark',   label: 'Dark',  icon: '☾' },
          ]}
        />
      </SettingsSection>

      <SettingsSection title="Highlight color">
        <div className="flex flex-wrap gap-3">
          {ACCENT_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              onClick={() => setAccent(opt.id as AccentColor)}
              aria-label={opt.label}
              title={opt.label}
              style={{ backgroundColor: opt.hex }}
              className={`relative h-9 w-9 rounded-full transition-transform ${
                accent === opt.id ? 'scale-110' : 'hover:scale-105'
              }`}
            >
              {accent === opt.id && (
                <span className="absolute inset-[-4px] rounded-full ring-2 ring-zinc-900 dark:ring-zinc-100" />
              )}
            </button>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button className={PRIMARY_BTN}>Primary action</button>
          <span className="text-accent text-sm">Accent text</span>
          <span className="inline-block h-3 w-12 rounded-full bg-accent" />
        </div>
      </SettingsSection>

      <SettingsSection title="About">
        <dl className="text-sm space-y-2">
          <Row label="Client" value="TypeStack desktop 0.1.0" />
          <Row label="Server" value={serverUrl} />
        </dl>
      </SettingsSection>
    </div>
  );
}

function SettingsSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-8">
      <h3 className="text-base font-medium mb-3">{title}</h3>
      {children}
    </section>
  );
}

function Segment<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; icon?: string }[];
}) {
  return (
    <div className="inline-flex p-0.5 rounded-xl bg-zinc-200/70 dark:bg-zinc-800/70">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={`px-4 py-1.5 text-sm rounded-lg transition-colors ${
            value === o.value
              ? 'bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100 shadow-sm'
              : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
          }`}
        >
          {o.icon && <span className="mr-1.5" aria-hidden>{o.icon}</span>}
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-zinc-500">{label}</dt>
      <dd className="text-zinc-800 dark:text-zinc-200 truncate">{value}</dd>
    </div>
  );
}
