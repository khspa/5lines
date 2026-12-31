'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import type { AdminStatsPayload } from '@/lib/statsStore';
import type { StoryId } from '@/lib/types';
import type { AdminVariantStory } from './AdminModal';

interface AdminDashboardProps {
  initialAuthenticated: boolean;
  passwordConfigured: boolean;
}

function formatPercent(value: number | null): string {
  return value === null ? '—' : `${value}%`;
}

function formatAvgLines(value: number | null): string {
  return value === null ? '—' : `${value} 句`;
}

export default function AdminDashboard({
  initialAuthenticated,
  passwordConfigured,
}: AdminDashboardProps) {
  const passwordId = useId();
  const [authenticated, setAuthenticated] = useState(initialAuthenticated);
  const [password, setPassword] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState('');

  const [tab, setTab] = useState<'stats' | 'variants'>('stats');
  const [stats, setStats] = useState<AdminStatsPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [variantStories, setVariantStories] = useState<
    AdminVariantStory[] | null
  >(null);
  const [variantsLoading, setVariantsLoading] = useState(false);
  const [selectedStoryId, setSelectedStoryId] = useState<StoryId>('ferry');

  const loadStats = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await fetch('/api/admin/stats', { cache: 'no-store' });
      if (res.status === 401) {
        setAuthenticated(false);
        setStats(null);
        return;
      }
      if (!res.ok) {
        setLoadError('暫時未能讀取數據。');
        return;
      }
      const payload = (await res.json()) as AdminStatsPayload;
      setStats(payload);
    } catch {
      setLoadError('連線暫時中斷，請稍後再試。');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadVariants = useCallback(async () => {
    setVariantsLoading(true);
    try {
      const res = await fetch('/api/admin/variants', { cache: 'no-store' });
      if (res.status === 401) {
        setAuthenticated(false);
        setVariantStories(null);
        return;
      }
      if (!res.ok) return;
      const payload = (await res.json()) as { stories: AdminVariantStory[] };
      setVariantStories(payload.stories);
    } catch {
      // Ignore transient error.
    } finally {
      setVariantsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authenticated) {
      void loadStats();
    }
  }, [authenticated, loadStats]);

  useEffect(() => {
    if (authenticated && tab === 'variants' && !variantStories && !variantsLoading) {
      void loadVariants();
    }
  }, [authenticated, tab, variantStories, variantsLoading, loadVariants]);

  async function handleLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loginBusy) return;
    if (!password.trim()) {
      setLoginError('請輸入密碼。');
      return;
    }

    setLoginBusy(true);
    setLoginError('');
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setLoginError(data.error || '密碼不正確。');
        return;
      }
      setPassword('');
      setAuthenticated(true);
    } catch {
      setLoginError('連線暫時中斷，請稍後再試。');
    } finally {
      setLoginBusy(false);
    }
  }

  async function handleLogout() {
    try {
      await fetch('/api/admin/logout', { method: 'POST' });
    } catch {
      // Clear local state regardless.
    }
    setAuthenticated(false);
    setStats(null);
    setVariantStories(null);
    setTab('stats');
    setPassword('');
    setLoginError('');
  }

  if (!authenticated) {
    return (
      <main className="mx-auto flex min-h-[100dvh] max-w-sm flex-col justify-center bg-paper px-6 py-12 text-ink">
        <div className="space-y-8">
          <div>
            <h1 className="font-kai text-3xl tracking-[0.16em] text-ink">
              動搖
            </h1>
            <p className="mt-2 text-xs tracking-[0.2em] text-muted">數據後台</p>
          </div>

          {!passwordConfigured ? (
            <p role="alert" className="border-t border-rule pt-6 text-sm leading-relaxed text-ochre">
              尚未設定環境變數，暫時無法登入後台。
            </p>
          ) : (
            <form onSubmit={handleLogin} className="space-y-6 border-t border-rule pt-6">
              <div>
                <label htmlFor={passwordId} className="sr-only-label">
                  管理密碼
                </label>
                <input
                  id={passwordId}
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="輸入密碼"
                  className="w-full border-0 border-b border-rule bg-transparent px-1 py-2.5 text-base text-ink placeholder:text-muted focus:border-ink focus:outline-none"
                />
              </div>

              {loginError && (
                <p role="alert" className="text-sm text-ochre">
                  {loginError}
                </p>
              )}

              <div>
                <button
                  type="submit"
                  disabled={loginBusy}
                  className="ink-button w-full"
                >
                  {loginBusy ? '驗證中……' : '進入'}
                </button>
              </div>
            </form>
          )}
        </div>
      </main>
    );
  }

  const totals = stats?.totals ?? {
    plays: 0,
    successes: 0,
    inverts: 0,
    winRate: null,
    avgLines: null,
  };

  return (
    <main className="mx-auto min-h-[100dvh] max-w-5xl bg-paper px-6 py-10 text-ink sm:px-10 sm:py-14">
      <header className="flex flex-wrap items-baseline justify-between gap-4 border-b border-rule pb-5">
        <div>
          <h1 className="font-kai text-3xl tracking-[0.14em] text-ink">
            數據後台
          </h1>
          <p className="mt-1 text-xs tracking-[0.18em] text-muted">
            動搖・匿名完局統計
          </p>
        </div>

        <div className="flex items-center gap-5 text-xs tracking-wider text-muted">
          <button
            type="button"
            onClick={() => void loadStats()}
            disabled={loading}
            className="transition-colors hover:text-ink disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            {loading ? '更新中……' : '重新整理'}
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="transition-colors hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            登出
          </button>
        </div>
      </header>

      <div className="mt-6 flex items-center gap-6 border-b border-rule" role="tablist" aria-label="後台項目">
        {(
          [
            { id: 'stats', label: '數據' },
            { id: 'variants', label: '劇本真相' },
          ] as const
        ).map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              className={`whitespace-nowrap border-b-2 pb-3 text-sm tracking-wider transition-colors ${
                active
                  ? 'border-ink text-ink'
                  : 'border-transparent text-muted hover:text-ink'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === 'stats' && (
        <>
          {loadError && (
            <p role="alert" className="mt-6 text-sm text-ochre">
              {loadError}
            </p>
          )}

      {stats && !stats.configured && (
        <p className="mt-8 border border-rule px-5 py-4 text-sm leading-relaxed text-muted">
          目前尚未連線至統計資料庫，暫無可顯示數據。
        </p>
      )}

      {/* Top overview numbers */}
      <section
        aria-label="總覽數據"
        className="mt-8 grid grid-cols-2 gap-x-8 gap-y-6 border-b border-rule pb-8 sm:grid-cols-3 lg:grid-cols-5"
      >
        <div>
          <p className="text-xs tracking-[0.16em] text-muted">總排練局數</p>
          <p className="mt-2 font-kai text-3xl tabular-nums text-ink">
            {stats ? totals.plays : '—'}
          </p>
        </div>
        <div>
          <p className="text-xs tracking-[0.16em] text-muted">動搖成功</p>
          <p className="mt-2 font-kai text-3xl tabular-nums text-ink">
            {stats ? totals.successes : '—'}
          </p>
        </div>
        <div>
          <p className="text-xs tracking-[0.16em] text-muted">反轉結局</p>
          <p className="mt-2 font-kai text-3xl tabular-nums text-ink">
            {stats ? totals.inverts : '—'}
          </p>
        </div>
        <div>
          <p className="text-xs tracking-[0.16em] text-muted">整體成功率</p>
          <p className="mt-2 font-kai text-3xl tabular-nums text-ink">
            {stats ? formatPercent(totals.winRate) : '—'}
          </p>
        </div>
        <div>
          <p className="text-xs tracking-[0.16em] text-muted">成功平均句數</p>
          <p className="mt-2 font-kai text-3xl tabular-nums text-ink">
            {stats ? formatAvgLines(totals.avgLines) : '—'}
          </p>
        </div>
      </section>

      {/* Per-story breakdown table */}
      <section aria-label="各題目明細" className="mt-10">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[44rem] border-collapse text-start text-sm">
            <thead>
              <tr className="border-b border-ink/20 text-xs tracking-wider text-muted">
                <th className="py-3 pr-4 text-start font-normal">題目名稱</th>
                <th className="px-3 py-3 text-start font-normal">類別</th>
                <th className="px-3 py-3 text-end font-normal">總局數</th>
                <th className="px-3 py-3 text-end font-normal">成功</th>
                <th className="px-3 py-3 text-end font-normal">險勝</th>
                <th className="px-3 py-3 text-end font-normal">反轉</th>
                <th className="px-3 py-3 text-end font-normal">失敗</th>
                <th className="px-3 py-3 text-end font-normal">成功率</th>
                <th className="py-3 pl-3 text-end font-normal">平均句數</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {stats?.rows.map((row) => (
                <tr key={row.storyId} className="text-ink">
                  <td className="py-4 pr-4 font-kai text-base">{row.title}</td>
                  <td className="px-3 py-4 text-xs text-muted">
                    {row.category === 'script' ? '話術' : '故事'}
                  </td>
                  <td className="px-3 py-4 text-end tabular-nums">{row.plays}</td>
                  <td className="px-3 py-4 text-end tabular-nums">{row.wins}</td>
                  <td className="px-3 py-4 text-end tabular-nums">{row.pyrrhic}</td>
                  <td className="px-3 py-4 text-end tabular-nums">{row.inverts}</td>
                  <td className="px-3 py-4 text-end tabular-nums">{row.fails}</td>
                  <td className="px-3 py-4 text-end tabular-nums">
                    {formatPercent(row.winRate)}
                  </td>
                  <td className="py-4 pl-3 text-end tabular-nums">
                    {formatAvgLines(row.avgLines)}
                  </td>
                </tr>
              ))}
              {!stats && !loading && !loadError && (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-xs text-muted">
                    尚未取得數據。
                  </td>
                </tr>
              )}
              {loading && !stats && (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-xs text-muted">
                    讀取數據中……
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {stats && stats.configured && totals.plays === 0 && (
          <p className="mt-6 text-xs tracking-wider text-muted">
            目前尚無任何完局紀錄。
          </p>
        )}
      </section>
        </>
      )}

      {tab === 'variants' && (
        <section aria-label="劇本真相與變體" className="mt-8 space-y-6">
          {variantsLoading && !variantStories && (
            <p className="text-xs text-muted">讀取劇本設定中……</p>
          )}
          {variantStories && (() => {
            const activeStory =
              variantStories.find((s) => s.id === selectedStoryId) ??
              variantStories[0];
            return (
              <>
                <div className="flex flex-wrap gap-2">
                  {variantStories.map((s) => {
                    const active = activeStory?.id === s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setSelectedStoryId(s.id)}
                        className={`border px-3 py-1.5 text-xs transition-colors ${
                          active
                            ? 'border-ink bg-ink text-paper'
                            : 'border-rule bg-transparent text-muted hover:border-ink hover:text-ink'
                        }`}
                      >
                        {s.title}
                      </button>
                    );
                  })}
                </div>

                {activeStory && (
                  <div className="space-y-4">
                    <div className="border-y border-rule py-4 text-sm leading-relaxed text-muted">
                      <p>
                        <span className="text-ochre">紅線：</span>
                        {activeStory.redline}
                      </p>
                      <p className="mt-2">
                        <span className="text-ink">反轉條件：</span>
                        {activeStory.invert_hint}
                      </p>
                    </div>

                    <div className="divide-y divide-rule">
                      {activeStory.variants.map((v, idx) => (
                        <div key={v.id} className="space-y-2 py-5 text-sm leading-relaxed">
                          <p className="font-kai text-base text-ink">
                            變體 {idx + 1}（{v.id}）
                          </p>
                          <p className="text-ink">
                            <span className="text-muted">隱藏執念：</span>
                            {v.hidden_agenda}
                          </p>
                          <p className="text-ochre">
                            <span>文字暗門：</span>
                            {v.trap_clause}
                          </p>
                          <p className="text-muted">
                            <span>開場線索：</span>
                            {v.opening_hint}
                          </p>
                          <p className="text-muted">
                            <span>預設開場：</span>
                            {v.opening_line}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            );
          })()}
        </section>
      )}
    </main>
  );
}
