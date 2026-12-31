'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { KeyRound, X } from 'lucide-react';
import type { AdminStatsPayload } from '@/lib/statsStore';
import type { StoryCategory, StoryId } from '@/lib/types';

export interface AdminVariantStory {
  id: StoryId;
  category: StoryCategory;
  title: string;
  opponent_name: string;
  redline: string;
  invert_hint: string;
  variants: Array<{
    id: string;
    hidden_agenda: string;
    trap_clause: string;
    opening_hint: string;
    opening_line: string;
    player_ammo: [string, string, string];
  }>;
}

export interface LiveDebugState {
  inSession: boolean;
  storyTitle: string;
  variantId?: string;
  completedTurns: number;
  score: number;
  caughtTrap: boolean;
  ruleBrokenCount: number;
  mood: string;
  hiddenAgenda: string;
  trapClause: string;
}

type AdminTab = 'stats' | 'variants' | 'debug';

function formatPercent(value: number | null): string {
  return value === null ? '—' : `${value}%`;
}

function formatAvgLines(value: number | null): string {
  return value === null ? '—' : `${value} 句`;
}

export function AdminIconButton({
  authenticated,
  onClick,
}: {
  authenticated: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={authenticated ? '開啟管理面板' : '管理登入'}
      title={authenticated ? '管理面板' : '管理登入'}
      className={`inline-flex shrink-0 items-center justify-center p-1 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
        authenticated
          ? 'text-ink'
          : 'text-muted/60 hover:text-ink'
      }`}
    >
      <KeyRound className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
    </button>
  );
}

interface AdminModalProps {
  open: boolean;
  authenticated: boolean;
  onAuthChange: (next: boolean) => void;
  liveDebug: LiveDebugState;
  onResetLocalProgress: () => void;
  onClose: () => void;
}

export default function AdminModal({
  open,
  authenticated,
  onAuthChange,
  liveDebug,
  onResetLocalProgress,
  onClose,
}: AdminModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const onCloseRef = useRef(onClose);
  const titleId = useId();
  const passwordId = useId();

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const [tab, setTab] = useState<AdminTab>('stats');
  const [password, setPassword] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState('');

  const [stats, setStats] = useState<AdminStatsPayload | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState('');

  const [variantStories, setVariantStories] = useState<AdminVariantStory[] | null>(null);
  const [variantsLoading, setVariantsLoading] = useState(false);
  const [selectedStoryId, setSelectedStoryId] = useState<StoryId>('ferry');

  const [resetNotice, setResetNotice] = useState('');

  const loadStats = useCallback(async () => {
    setStatsLoading(true);
    setStatsError('');
    try {
      const res = await fetch('/api/admin/stats', { cache: 'no-store' });
      if (res.status === 401) {
        onAuthChange(false);
        setStats(null);
        return;
      }
      if (!res.ok) {
        setStatsError('暫時未能讀取數據。');
        return;
      }
      const data = (await res.json()) as AdminStatsPayload;
      setStats(data);
      onAuthChange(true);
    } catch {
      setStatsError('連線暫時中斷，請稍後再試。');
    } finally {
      setStatsLoading(false);
    }
  }, [onAuthChange]);

  const loadVariants = useCallback(async () => {
    setVariantsLoading(true);
    try {
      const res = await fetch('/api/admin/variants', { cache: 'no-store' });
      if (res.status === 401) {
        onAuthChange(false);
        setVariantStories(null);
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as { stories: AdminVariantStory[] };
      setVariantStories(data.stories);
    } catch {
      // Ignore transient network error; user can retry tab.
    } finally {
      setVariantsLoading(false);
    }
  }, [onAuthChange]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      setLoginError('');
      setResetNotice('');
      if (!dialog.open) {
        dialog.showModal();
      }
      if (authenticated) {
        void loadStats();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, authenticated, loadStats]);

  useEffect(() => {
    if (open && authenticated && tab === 'variants' && !variantStories && !variantsLoading) {
      void loadVariants();
    }
  }, [open, authenticated, tab, variantStories, variantsLoading, loadVariants]);

  // Fallback light-dismiss for browsers without <dialog closedby="any"> (e.g. Safari)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onCloseRef.current();
    };

    dialog.addEventListener('close', handleClose);

    if ('closedBy' in HTMLDialogElement.prototype) {
      return () => {
        dialog.removeEventListener('close', handleClose);
      };
    }

    const isOutside = (event: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };

    let pressedOutside = false;
    const handlePointerDown = (event: PointerEvent) => {
      pressedOutside = isOutside(event);
    };
    const handlePointerUp = (event: PointerEvent) => {
      if (pressedOutside && isOutside(event)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', handlePointerDown);
    dialog.addEventListener('pointerup', handlePointerUp);

    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('pointerdown', handlePointerDown);
      dialog.removeEventListener('pointerup', handlePointerUp);
    };
  }, []);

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
      onAuthChange(true);
      void loadStats();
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
    onAuthChange(false);
    setStats(null);
    setVariantStories(null);
    setPassword('');
    setLoginError('');
    setTab('stats');
  }

  function handleResetClick() {
    onResetLocalProgress();
    setResetNotice('已清除本機紀錄（最短句數、已解鎖結局與上一局變體）。');
  }

  const activeVariantStory =
    variantStories?.find((s) => s.id === selectedStoryId) ?? variantStories?.[0] ?? null;

  const totals = stats?.totals ?? {
    plays: 0,
    successes: 0,
    inverts: 0,
    winRate: null,
    avgLines: null,
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="m-auto"
      style={{
        width: authenticated
          ? 'min(48rem, calc(100vw - 1.5rem))'
          : 'min(26rem, calc(100vw - 2rem))',
      }}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4 border-b border-rule pb-4">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="font-kai text-2xl tracking-wider text-ink"
            >
              {authenticated ? '管理面板' : '管理登入'}
            </h2>
            {authenticated && (
              <p className="mt-1 text-xs tracking-[0.16em] text-muted">
                動搖・後台數據與劇本檢視
              </p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-4">
            {authenticated && (
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="whitespace-nowrap text-xs text-muted transition-colors hover:text-ink"
              >
                登出
              </button>
            )}
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label="關閉管理面板"
              className="p-1 text-muted transition-colors hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            >
              <X className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
        </div>

        {!authenticated ? (
          <form onSubmit={handleLogin} className="mt-6 space-y-5">
            <div>
              <label htmlFor={passwordId} className="block text-xs text-muted">
                通行碼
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
                className="mt-1 w-full border-0 border-b border-rule bg-transparent px-1 py-2.5 text-base text-ink placeholder:text-muted focus:border-ink focus:outline-none"
              />
            </div>

            {loginError && (
              <p role="alert" className="text-sm text-ochre">
                {loginError}
              </p>
            )}

            <div className="flex items-center justify-between pt-1">
              <span className="text-xs text-muted">登入後不離開目前畫面</span>
              <button type="submit" disabled={loginBusy} className="ink-button">
                {loginBusy ? '驗證中……' : '進入'}
              </button>
            </div>
          </form>
        ) : (
          <div className="mt-5">
            {/* Minimal hairline tab bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-rule">
              <div className="flex items-center gap-6" role="tablist" aria-label="管理項目">
                {(
                  [
                    { id: 'stats', label: '數據' },
                    { id: 'variants', label: '劇本真相' },
                    { id: 'debug', label: '實測偵錯' },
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
                <button
                  type="button"
                  onClick={() => void loadStats()}
                  disabled={statsLoading}
                  className="mb-3 whitespace-nowrap text-xs text-muted transition-colors hover:text-ink disabled:opacity-40"
                >
                  {statsLoading ? '更新中……' : '重新整理'}
                </button>
              )}
            </div>

            {/* Tab 1: Anonymous Firestore Stats */}
            {tab === 'stats' && (
              <div className="mt-6 space-y-6">
                {statsError && (
                  <p role="alert" className="text-sm text-ochre">
                    {statsError}
                  </p>
                )}

                {stats && !stats.configured && (
                  <p className="border border-rule px-4 py-3 text-xs leading-relaxed text-muted">
                    目前尚未連線至統計資料庫，暫無可顯示數據。
                  </p>
                )}

                <div className="grid grid-cols-2 gap-x-6 gap-y-5 border-b border-rule pb-6 sm:grid-cols-3 lg:grid-cols-5">
                  <div>
                    <p className="text-xs text-muted">總排練局數</p>
                    <p className="mt-1 font-kai text-2xl tabular-nums text-ink">
                      {stats ? totals.plays : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted">動搖成功</p>
                    <p className="mt-1 font-kai text-2xl tabular-nums text-ink">
                      {stats ? totals.successes : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted">反轉結局</p>
                    <p className="mt-1 font-kai text-2xl tabular-nums text-ink">
                      {stats ? totals.inverts : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted">整體成功率</p>
                    <p className="mt-1 font-kai text-2xl tabular-nums text-ink">
                      {stats ? formatPercent(totals.winRate) : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted">成功平均句數</p>
                    <p className="mt-1 font-kai text-2xl tabular-nums text-ink">
                      {stats ? formatAvgLines(totals.avgLines) : '—'}
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[36rem] border-collapse text-start text-xs sm:text-sm">
                    <thead>
                      <tr className="border-b border-ink/20 text-xs text-muted">
                        <th className="py-2.5 pr-3 text-start font-normal">題目名稱</th>
                        <th className="px-2 py-2.5 text-start font-normal">類別</th>
                        <th className="px-2 py-2.5 text-end font-normal">總局數</th>
                        <th className="px-2 py-2.5 text-end font-normal">成功</th>
                        <th className="px-2 py-2.5 text-end font-normal">險勝</th>
                        <th className="px-2 py-2.5 text-end font-normal">反轉</th>
                        <th className="px-2 py-2.5 text-end font-normal">失敗</th>
                        <th className="px-2 py-2.5 text-end font-normal">成功率</th>
                        <th className="py-2.5 pl-2 text-end font-normal">平均句數</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-rule">
                      {stats?.rows.map((row) => (
                        <tr key={row.storyId} className="text-ink">
                          <td className="py-3 pr-3 font-kai text-sm sm:text-base">
                            {row.title}
                          </td>
                          <td className="px-2 py-3 text-xs text-muted">
                            {row.category === 'script' ? '話術' : '故事'}
                          </td>
                          <td className="px-2 py-3 text-end tabular-nums">{row.plays}</td>
                          <td className="px-2 py-3 text-end tabular-nums">{row.wins}</td>
                          <td className="px-2 py-3 text-end tabular-nums">{row.pyrrhic}</td>
                          <td className="px-2 py-3 text-end tabular-nums">{row.inverts}</td>
                          <td className="px-2 py-3 text-end tabular-nums">{row.fails}</td>
                          <td className="px-2 py-3 text-end tabular-nums">
                            {formatPercent(row.winRate)}
                          </td>
                          <td className="py-3 pl-2 text-end tabular-nums">
                            {formatAvgLines(row.avgLines)}
                          </td>
                        </tr>
                      ))}
                      {statsLoading && !stats && (
                        <tr>
                          <td colSpan={9} className="py-6 text-center text-xs text-muted">
                            讀取數據中……
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Tab 2: Protected Variants & Hidden Truths Inspector */}
            {tab === 'variants' && (
              <div className="mt-6 space-y-5">
                {variantsLoading && !variantStories && (
                  <p className="text-xs text-muted">讀取劇本設定中……</p>
                )}

                {variantStories && (
                  <>
                    <div className="flex flex-wrap gap-2">
                      {variantStories.map((s) => {
                        const active = activeVariantStory?.id === s.id;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => setSelectedStoryId(s.id)}
                            className={`border px-2.5 py-1 text-xs transition-colors ${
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

                    {activeVariantStory && (
                      <div className="space-y-4">
                        <div className="border-y border-rule py-3 text-xs leading-relaxed text-muted">
                          <p>
                            <span className="text-ochre">紅線：</span>
                            {activeVariantStory.redline}
                          </p>
                          <p className="mt-1.5">
                            <span className="text-ink">反轉條件：</span>
                            {activeVariantStory.invert_hint}
                          </p>
                        </div>

                        <div className="divide-y divide-rule">
                          {activeVariantStory.variants.map((v, idx) => (
                            <div key={v.id} className="space-y-2 py-4 text-xs leading-relaxed">
                              <p className="font-kai text-sm text-ink">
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
                )}
              </div>
            )}

            {/* Tab 3: Live Playtest Debug & Local Reset */}
            {tab === 'debug' && (
              <div className="mt-6 space-y-6 text-sm">
                <section className="space-y-2 border-b border-rule pb-5">
                  <h3 className="text-xs tracking-[0.16em] text-muted">
                    本局即時狀態
                  </h3>
                  {liveDebug.inSession ? (
                    <div className="space-y-1.5 pt-1 text-xs leading-relaxed">
                      <p className="text-ink">
                        劇目：{liveDebug.storyTitle}
                        {liveDebug.variantId ? `（${liveDebug.variantId}）` : ''}
                      </p>
                      <p className="text-muted">
                        進度：已說 {liveDebug.completedTurns} 句・動搖分 {liveDebug.score}・暗門已封：{liveDebug.caughtTrap ? '是' : '否'}・觸犯禁忌 {liveDebug.ruleBrokenCount} 次・神情「{liveDebug.mood}」
                      </p>
                      {liveDebug.hiddenAgenda && (
                        <p className="pt-1 text-ink">
                          <span className="text-muted">本局執念：</span>
                          {liveDebug.hiddenAgenda}
                        </p>
                      )}
                      {liveDebug.trapClause && (
                        <p className="text-ochre">
                          <span>本局暗門：</span>
                          {liveDebug.trapClause}
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="pt-1 text-xs text-muted">
                      目前停在大廳；進入任一對話後再點開此處，即可即時查看本局抽中的執念、暗門與動搖分。
                    </p>
                  )}
                </section>

                <section className="space-y-3">
                  <h3 className="text-xs tracking-[0.16em] text-muted">
                    本機測試工具
                  </h3>
                  <p className="text-xs leading-relaxed text-muted">
                    清除此裝置儲存的最短句數、四結局圓點進度與上一局變體紀錄（不影響雲端統計）。
                  </p>
                  <button
                    type="button"
                    onClick={handleResetClick}
                    className="border border-rule px-3.5 py-2 text-xs text-ink transition-colors hover:border-ink"
                  >
                    清除本機紀錄
                  </button>
                  {resetNotice && (
                    <p className="text-xs text-ochre">{resetNotice}</p>
                  )}
                </section>
              </div>
            )}
          </div>
        )}
      </div>
    </dialog>
  );
}
