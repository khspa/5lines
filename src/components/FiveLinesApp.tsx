'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  MessageSquare,
  RotateCcw,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  EndingKind,
  EndingReveal,
  HistoryEntry,
  PublicStoryDefinition,
  SessionData,
  SessionInitResponse,
  StoryId,
  StoryPublicStats,
  TranscriptEntry,
  TurnEvaluation,
  TurnResponse,
} from '@/lib/types';
import { soundEngine, type SoundScene } from '@/lib/soundEngine';
import AdminModal, { AdminIconButton } from './AdminModal';
import EndingsDialog from './EndingsDialog';
import FeedbackDialog, { FeedbackIconButton } from './FeedbackDialog';
import InkBackgroundCanvas, { type InkScene } from './InkBackgroundCanvas';

const TOTAL_TURNS = 5;
const CHINESE_NUMERALS = ['零', '一', '二', '三', '四', '五'] as const;
const ENDING_ORDER: readonly EndingKind[] = [
  'win',
  'pyrrhic',
  'invert',
  'fail',
] as const;

function readBestLines(storyId: StoryId): number | null {
  try {
    const raw = window.localStorage.getItem(`sway_best_lines_${storyId}`);
    if (!raw) return null;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed >= 1 && parsed <= TOTAL_TURNS
      ? parsed
      : null;
  } catch {
    return null;
  }
}

function readUnlockedEndings(storyId: StoryId): EndingKind[] {
  try {
    const raw = window.localStorage.getItem(`sway_endings_${storyId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is EndingKind =>
      ENDING_ORDER.includes(item as EndingKind)
    );
  } catch {
    return [];
  }
}

function readLastVariantId(storyId: StoryId): string | undefined {
  try {
    const raw = window.localStorage.getItem(`sway_last_variant_${storyId}`);
    return raw && raw.trim() ? raw.trim() : undefined;
  } catch {
    return undefined;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or private-browsing errors.
  }
}

function formatPublicStatsLine(stats?: StoryPublicStats): string | null {
  if (!stats || stats.plays < 1) return null;
  if (stats.winRate > 0 && stats.avgLines !== null) {
    return `${stats.plays} 人排練過・成功率 ${stats.winRate}%・平均 ${stats.avgLines} 句`;
  }
  return `${stats.plays} 人排練過・暫未有人令對方動搖`;
}

function formatDialogueLine(text: string): string {
  let inner = text.trim();
  if (!inner) return '';
  while (/^[「『]/.test(inner) && /[」』]$/.test(inner)) {
    const next = inner
      .replace(/^[「『]+/, '')
      .replace(/[」』]+$/, '')
      .trim();
    if (next === inner) break;
    inner = next;
  }
  inner = inner.replace(/^「+/, '').replace(/」+$/, '').trim();
  return inner ? `「${inner}」` : text.trim();
}

type ViewMode = 'lobby' | 'initializing' | 'dialogue' | 'ending';

function formatRemainingText(displayedTurns: number, isFinished: boolean): string {
  if (isFinished) return '對話已止';
  const left = Math.max(0, TOTAL_TURNS - displayedTurns);
  return `剩餘 ${left} 句`;
}

function formatDeltaLabel(delta: -1 | 0 | 1 | 2): string {
  if (delta >= 2) return '大有鬆動';
  if (delta === 1) return '推進一分';
  if (delta === 0) return '原地打轉';
  return '觸犯逆鱗';
}

interface FiveLinesAppProps {
  stories: PublicStoryDefinition[];
}

export default function FiveLinesApp({ stories }: FiveLinesAppProps) {
  const inputId = useId();
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const composerFormRef = useRef<HTMLFormElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const startButtonRef = useRef<HTMLButtonElement | null>(null);
  const initRequestRef = useRef(0);
  const recordedRoundRef = useRef<number | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [view, setView] = useState<ViewMode>('lobby');
  const [selectedId, setSelectedId] = useState<StoryId>(stories[0].id);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackMode, setFeedbackMode] = useState<'feedback' | 'prompt'>(
    'feedback'
  );
  const [endingsDialogStory, setEndingsDialogStory] =
    useState<PublicStoryDefinition | null>(null);
  const [adminOpen, setAdminOpen] = useState(false);
  const [adminAuthed, setAdminAuthed] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);

  // Anonymous collective stats loaded from /api/stats (never fabricated)
  const [statsMap, setStatsMap] = useState<
    Partial<Record<StoryId, StoryPublicStats>>
  >({});

  // Persisted replayability progress (loaded after mount for hydration safety)
  const [bestLinesMap, setBestLinesMap] = useState<
    Partial<Record<StoryId, number>>
  >({});
  const [unlockedEndingsMap, setUnlockedEndingsMap] = useState<
    Partial<Record<StoryId, EndingKind[]>>
  >({});
  const [lastVariantMap, setLastVariantMap] = useState<
    Partial<Record<StoryId, string>>
  >({});

  // Active session state
  const [activeStory, setActiveStory] = useState<PublicStoryDefinition>(stories[0]);
  const [sessionData, setSessionData] = useState<SessionData | null>(null);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [evaluations, setEvaluations] = useState<TurnEvaluation[]>([]);
  const [completedTurns, setCompletedTurns] = useState(0);
  const [score, setScore] = useState(0);
  const [caughtTrap, setCaughtTrap] = useState(false);
  const [ruleBrokenCount, setRuleBrokenCount] = useState(0);
  const [mood, setMood] = useState('靜候開口');
  const [hasOpponentMood, setHasOpponentMood] = useState(false);
  const [ending, setEnding] = useState<EndingReveal | null>(null);
  const [isNewRecord, setIsNewRecord] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [showAmmo, setShowAmmo] = useState(true);

  const [draft, setDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorText, setErrorText] = useState('');

  const selectedStory =
    stories.find((story) => story.id === selectedId) ?? stories[0];

  const isFinished = ending !== null;
  const displayedTurns = isFinished
    ? completedTurns
    : submitting
      ? Math.min(TOTAL_TURNS, completedTurns + 1)
      : completedTurns;
  const activeAmmo = sessionData?.player_ammo ?? activeStory.player_ammo;

  const currentInkScene: InkScene =
    view === 'lobby' ? 'lobby' : activeStory.id;

  const lastOpponentIndex = useMemo(() => {
    for (let i = transcript.length - 1; i >= 0; i -= 1) {
      if (transcript[i].kind === 'opponent') return i;
    }
    return -1;
  }, [transcript]);

  // Deduplicate trap tags so only the first turn where caughtTrap transitions false -> true shows 「識破暗門」.
  const evaluationsWithTags = useMemo(() => {
    let trapAlreadyMarked = false;
    return evaluations.map((item, idx) => {
      let trapLabel: { text: string; className: string } | null = null;
      if (item.caughtTrap) {
        if (!trapAlreadyMarked) {
          trapAlreadyMarked = true;
          trapLabel = { text: '識破暗門', className: 'text-ink' };
        } else {
          const isFinal = idx === evaluations.length - 1;
          trapLabel = {
            text: isFinal ? '收尾' : '穩固勝局',
            className: 'text-muted',
          };
        }
      }
      return { item, trapLabel };
    });
  }, [evaluations]);

  async function fetchPublicStats() {
    try {
      const res = await fetch('/api/stats', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as Partial<
        Record<StoryId, StoryPublicStats>
      >;
      if (data && typeof data === 'object') {
        setStatsMap(data);
      }
    } catch {
      // Gracefully hide stats when unavailable; never fabricate numbers.
    }
  }

  // Sync persisted sound preference, replayability progress, collective stats, first-gesture unlock, and tab visibility.
  useEffect(() => {
    setSoundEnabled(soundEngine.isEnabled());

    const nextBest: Partial<Record<StoryId, number>> = {};
    const nextEndings: Partial<Record<StoryId, EndingKind[]>> = {};
    const nextLastVariant: Partial<Record<StoryId, string>> = {};
    for (const s of stories) {
      const best = readBestLines(s.id);
      if (best !== null) nextBest[s.id] = best;
      const unlocked = readUnlockedEndings(s.id);
      if (unlocked.length > 0) nextEndings[s.id] = unlocked;
      const lastVar = readLastVariantId(s.id);
      if (lastVar) nextLastVariant[s.id] = lastVar;
    }
    setBestLinesMap(nextBest);
    setUnlockedEndingsMap(nextEndings);
    setLastVariantMap(nextLastVariant);

    void fetchPublicStats();

    const handleFirstGesture = () => {
      soundEngine.unlock();
    };
    const handleVisibility = () => {
      soundEngine.handleVisibilityChange(document.hidden);
    };

    window.addEventListener('pointerdown', handleFirstGesture, { once: true });
    window.addEventListener('keydown', handleFirstGesture, { once: true });
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, [stories]);

  // Crossfade procedural ambient bed smoothly with active scene.
  useEffect(() => {
    const soundScene: SoundScene =
      view === 'lobby' ? 'lobby' : view === 'ending' ? 'off' : activeStory.id;
    soundEngine.setScene(soundScene);
  }, [view, activeStory.id]);

  useEffect(() => {
    if (view === 'dialogue' && transcript.length > 2) {
      transcriptEndRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'end',
      });
    }
  }, [transcript.length, submitting, isFinished, view]);

  function toggleSound() {
    const next = soundEngine.setEnabled(!soundEnabled, true);
    setSoundEnabled(next);
  }

  function openFeedback() {
    setFeedbackMode('feedback');
    setFeedbackOpen(true);
  }

  function openPromptSubmit() {
    setFeedbackMode('prompt');
    setFeedbackOpen(true);
  }

  function resetLocalProgress() {
    try {
      for (const s of stories) {
        window.localStorage.removeItem(`sway_best_lines_${s.id}`);
        window.localStorage.removeItem(`sway_endings_${s.id}`);
        window.localStorage.removeItem(`sway_last_variant_${s.id}`);
      }
    } catch {
      // Ignore storage errors.
    }
    setBestLinesMap({});
    setUnlockedEndingsMap({});
    setLastVariantMap({});
    setIsNewRecord(false);
  }

  function persistOutcome(storyId: StoryId, outcome: EndingReveal) {
    if (outcome.isEarlyExit) {
      setIsNewRecord(false);
      return;
    }

    // Unlock ending dot for the 4 ending codes: win / pyrrhic / invert / fail
    setUnlockedEndingsMap((prev) => {
      const current = prev[storyId] ?? readUnlockedEndings(storyId);
      if (current.includes(outcome.kind)) return prev;
      const updated = [...current, outcome.kind];
      writeStorage(`sway_endings_${storyId}`, JSON.stringify(updated));
      return { ...prev, [storyId]: updated };
    });

    // Record shortest lines count when player swayed opponent (win or pyrrhic)
    if (
      (outcome.kind === 'win' || outcome.kind === 'pyrrhic') &&
      outcome.linesUsed >= 1
    ) {
      const prevBest = bestLinesMap[storyId] ?? readBestLines(storyId);
      if (prevBest === null || outcome.linesUsed < prevBest) {
        writeStorage(`sway_best_lines_${storyId}`, String(outcome.linesUsed));
        setBestLinesMap((prev) => ({ ...prev, [storyId]: outcome.linesUsed }));
        setIsNewRecord(true);
      } else {
        setIsNewRecord(false);
      }
    } else {
      setIsNewRecord(false);
    }

    // Fire anonymous collective stats increment exactly once per finished round.
    const roundToken = initRequestRef.current;
    if (
      recordedRoundRef.current !== roundToken &&
      outcome.linesUsed >= 1 &&
      outcome.linesUsed <= TOTAL_TURNS
    ) {
      recordedRoundRef.current = roundToken;
      void fetch('/api/stats/record', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storyId,
          outcome: outcome.kind,
          linesUsed: outcome.linesUsed,
        }),
      })
        .then((res) => (res.ok ? fetchPublicStats() : undefined))
        .catch(() => {
          // Ignore stats recording failures silently.
        });
    }
  }

  async function copyShareResult() {
    if (!ending) return;
    const origin =
      typeof window !== 'undefined' ? window.location.origin : '';
    const isSwayed = ending.kind === 'win' || ending.kind === 'pyrrhic';
    const summaryLine =
      isSwayed && !ending.isEarlyExit
        ? `用 ${ending.linesUsed} 句動搖了他（${ending.title}${isNewRecord ? '・新紀錄' : ''}）`
        : ending.kind === 'invert'
          ? `解鎖反轉結局：${ending.title}・${ending.subtitle}`
          : `結局：${ending.title}`;
    const text = [`《動搖》・${activeStory.title}`, summaryLine, origin]
      .filter(Boolean)
      .join('\n');

    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const helper = document.createElement('textarea');
      helper.value = text;
      helper.style.position = 'fixed';
      helper.style.opacity = '0';
      document.body.appendChild(helper);
      helper.select();
      document.execCommand('copy');
      document.body.removeChild(helper);
    }

    setCopiedShare(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      setCopiedShare(false);
    }, 2000);
  }

  async function startStory(story: PublicStoryDefinition) {
    soundEngine.unlock();
    const requestId = initRequestRef.current + 1;
    initRequestRef.current = requestId;

    setActiveStory(story);
    setSelectedId(story.id);
    setSessionData(null);
    setTranscript([]);
    setHistory([]);
    setEvaluations([]);
    setCompletedTurns(0);
    setScore(0);
    setCaughtTrap(false);
    setRuleBrokenCount(0);
    setMood('靜候開口');
    setHasOpponentMood(false);
    setEnding(null);
    setIsNewRecord(false);
    setCopiedShare(false);
    setDraft('');
    setErrorText('');
    setShowAmmo(true);
    setView('initializing');
    window.scrollTo({ top: 0, behavior: 'auto' });

    const previousVariantId =
      lastVariantMap[story.id] ?? readLastVariantId(story.id);

    let nextSession: SessionData = {
      player_ammo: story.player_ammo,
      hidden_agenda: '',
      trap_clause: '',
      opening_line: story.opening_line,
      turn3_twist: story.turn3_twist,
      turn3_twist_swayed: story.turn3_twist_swayed,
    };

    try {
      const res = await fetch('/api/session/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storyId: story.id,
          previousVariantId,
        }),
      });

      if (res.ok) {
        const data = (await res.json()) as SessionInitResponse;
        if (
          Array.isArray(data.player_ammo) &&
          data.player_ammo.length === 3 &&
          data.opening_line
        ) {
          nextSession = {
            variantId: data.variantId,
            player_ammo: data.player_ammo,
            hidden_agenda: data.hidden_agenda || '',
            trap_clause: data.trap_clause || '',
            opening_line: data.opening_line,
            seed_angle: data.seed_angle,
            turn3_twist: data.turn3_twist || story.turn3_twist,
            turn3_twist_swayed:
              data.turn3_twist_swayed || story.turn3_twist_swayed,
          };
          if (data.variantId) {
            writeStorage(`sway_last_variant_${story.id}`, data.variantId);
            setLastVariantMap((prev) => ({
              ...prev,
              [story.id]: data.variantId,
            }));
          }
        }
      }
    } catch {
      // Network failure falls back gracefully to static story opening.
    }

    if (initRequestRef.current !== requestId) return;

    setSessionData(nextSession);
    setTranscript([
      { id: `${story.id}-stage-open`, kind: 'stage', text: story.opening_stage },
      {
        id: `${story.id}-line-open`,
        kind: 'opponent',
        speaker: story.opponent_name,
        text: nextSession.opening_line,
      },
    ]);
    setHistory([{ role: 'model', text: nextSession.opening_line }]);
    setView('dialogue');
    setTimeout(() => {
      textareaRef.current?.focus();
    }, 60);
  }

  function backToLobby() {
    initRequestRef.current += 1;
    setView('lobby');
    setErrorText('');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function finishEarly() {
    if (submitting) return;
    let kind: EndingKind = 'fail';
    let wasRuleBroken = false;
    let title = '提前結束';
    let subtitle = '主動離席';
    let epilogue =
      '你選擇在五句用盡之前收住了話頭。對手沒有多問，只靜靜看著你的背影淡入暮色——這場談判留下未竟的餘音。';

    if (ruleBrokenCount >= 2) {
      kind = 'fail';
      wasRuleBroken = true;
      title = '觸犯禁忌';
      subtitle = '談判破裂';
      epilogue = '禁忌已被兩度觸碰，對方不再聽你多說半句。';
    } else if (score >= 3 && caughtTrap) {
      kind = 'win';
      title = '提前收官';
      subtitle = '勝局已定';
      epilogue =
        '話音雖止，但對手早已鬆動，暗門也已封牢。無須多費唇舌，這場談判已經塵埃落定。';
    } else if (score >= 3) {
      kind = 'pyrrhic';
      title = '提前離席';
      subtitle = '中了暗門';
      epilogue =
        '你感覺到對方已經動搖，卻未能把最後那道字面縫隙完全封死便選擇轉身離開。';
    }

    setIsNewRecord(false);
    setEnding({
      kind,
      title,
      subtitle,
      epilogue,
      hiddenAgenda: sessionData?.hidden_agenda || '（本局因提前結束，未展開完整交鋒）',
      trapClause: sessionData?.trap_clause || '（本局因提前結束，尚未觸發完整暗門檢定）',
      finalScore: score,
      linesUsed: completedTurns,
      caughtTrap,
      ruleBrokenCount,
      wasRuleBroken,
      isEarlyExit: true,
    });
    setView('ending');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  async function submitLine(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || isFinished) return;

    const userMessage = draft.trim();
    if (!userMessage) {
      setErrorText('請先寫下你想說的那一句話。');
      return;
    }

    soundEngine.unlock();
    const currentTurn = completedTurns + 1;
    setSubmitting(true);
    setErrorText('');

    const optimisticEntryId = `${activeStory.id}-player-${currentTurn}`;
    const prevTranscript = transcript;
    setTranscript([
      ...transcript,
      {
        id: optimisticEntryId,
        kind: 'player',
        text: userMessage,
        turn: currentTurn,
      },
    ]);
    setDraft('');

    try {
      const res = await fetch('/api/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storyId: activeStory.id,
          turn: currentTurn,
          score,
          caughtTrap,
          ruleBrokenCount,
          previous_mood: hasOpponentMood ? mood : '',
          history,
          userMessage,
          session: sessionData
            ? {
                variantId: sessionData.variantId,
                player_ammo: sessionData.player_ammo,
                hidden_agenda: sessionData.hidden_agenda,
                trap_clause: sessionData.trap_clause,
                opening_line: sessionData.opening_line,
              }
            : undefined,
        }),
      });

      const data = (await res.json()) as TurnResponse & { error?: string };

      if (!res.ok) {
        setTranscript(prevTranscript);
        setDraft(userMessage);
        setErrorText(data.error || '對話暫時未能送出，請再試一次。');
        return;
      }

      const nextEntries: TranscriptEntry[] = [
        ...prevTranscript,
        {
          id: optimisticEntryId,
          kind: 'player',
          text: userMessage,
          turn: currentTurn,
          ruleBroken: data.rule_broken,
          ruleBrokenTotal: data.nextRuleBrokenCount,
        },
        {
          id: `${activeStory.id}-model-${currentTurn}`,
          kind: 'opponent',
          speaker: activeStory.opponent_name,
          action: data.action || undefined,
          text: data.line,
          mood: data.mood,
        },
      ];

      // Insert Turn 3 twist stage cue generated dynamically (or variant score-branched fallback).
      if (!data.isFinished && currentTurn === 2) {
        const twistText =
          data.turn_twist ||
          (data.nextScore >= 2
            ? sessionData?.turn3_twist_swayed || activeStory.turn3_twist_swayed
            : sessionData?.turn3_twist || activeStory.turn3_twist);
        if (twistText) {
          nextEntries.push({
            id: `${activeStory.id}-twist-turn3`,
            kind: 'stage',
            text: twistText,
          });
        }
      }

      const historyModelText = data.action
        ? `（${data.action}）${data.line}`
        : data.line;

      setTranscript(nextEntries);
      setHistory([
        ...history,
        { role: 'user', text: userMessage },
        { role: 'model', text: historyModelText },
      ]);
      setEvaluations([
        ...evaluations,
        {
          turn: currentTurn,
          userMessage,
          action: data.action || '',
          line: data.line,
          mood: data.mood,
          delta: data.delta,
          ruleBroken: data.rule_broken,
          caughtTrap: data.caught_trap,
          note: data.note || '',
          marginNote: data.margin_note,
        },
      ]);
      setCompletedTurns(currentTurn);
      setScore(data.nextScore);
      setCaughtTrap(data.nextCaughtTrap);
      setRuleBrokenCount(data.nextRuleBrokenCount);
      setMood(data.mood);
      setHasOpponentMood(true);
      if (data.ending) {
        persistOutcome(activeStory.id, data.ending);
        setEnding(data.ending);
      } else {
        setTimeout(() => {
          textareaRef.current?.focus();
        }, 60);
      }
    } catch {
      setTranscript(prevTranscript);
      setDraft(userMessage);
      setErrorText('連線暫時中斷，請再說一次。');
    } finally {
      setSubmitting(false);
    }
  }

  function handleDraftChange(event: React.ChangeEvent<HTMLTextAreaElement>) {
    const nextValue = event.target.value;
    if (nextValue.length > draft.length) {
      soundEngine.playTypeClick();
    }
    setDraft(nextValue);
  }

  function handleComposerKeyDown(
    event: React.KeyboardEvent<HTMLTextAreaElement>
  ) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      // Guard IME composition confirmation (including Safari's out-of-order keyCode 229).
      if (event.nativeEvent.isComposing || event.keyCode === 229) {
        return;
      }
      composerFormRef.current?.requestSubmit();
    }
  }

  const SoundToggleButton = (
    <button
      type="button"
      onClick={toggleSound}
      aria-pressed={soundEnabled}
      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs tracking-wider text-muted transition-colors hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink sm:text-sm"
    >
      {soundEnabled ? (
        <Volume2 className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
      ) : (
        <VolumeX className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
      )}
      <span>{soundEnabled ? '音效：開' : '音效：關'}</span>
    </button>
  );

  const RightControls = (
    <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
      {SoundToggleButton}
      <FeedbackIconButton onClick={openFeedback} />
      <AdminIconButton
        authenticated={adminAuthed}
        onClick={() => setAdminOpen(true)}
      />
    </div>
  );

  const storyItems = stories.filter((s) => s.category === 'story');
  const scriptItems = stories.filter((s) => s.category === 'script');
  const selectedStatsLine = formatPublicStatsLine(statsMap[selectedStory.id]);

  function renderLobbyItem(story: PublicStoryDefinition) {
    const isSelected = story.id === selectedStory.id;
    const bestLines = bestLinesMap[story.id];
    const unlocked = unlockedEndingsMap[story.id] ?? [];
    const statsLine = formatPublicStatsLine(statsMap[story.id]);
    return (
      <li
        key={story.id}
        className={`group flex items-start gap-2 border-l-2 pr-1 transition-colors ${
          isSelected
            ? 'border-ink'
            : 'border-transparent hover:border-rule'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            setSelectedId(story.id);
            if (typeof window !== 'undefined' && window.innerWidth < 1024) {
              window.requestAnimationFrame(() => {
                startButtonRef.current?.scrollIntoView({
                  behavior: 'smooth',
                  block: 'center',
                });
              });
            }
          }}
          onDoubleClick={() => startStory(story)}
          title="雙擊直接進入"
          aria-current={isSelected ? 'true' : undefined}
          className={`flex min-w-0 flex-1 items-baseline gap-4 py-4 pl-5 pr-1 text-start transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
            isSelected ? 'text-ink' : 'text-muted hover:text-ink'
          }`}
        >
          <span className="font-kai shrink-0 text-sm tracking-widest">
            {story.order}
          </span>
          <span className="min-w-0 flex-1">
            <span
              className={`block font-kai text-xl tracking-wide ${
                isSelected ? 'text-ink' : 'text-muted group-hover:text-ink'
              }`}
            >
              {story.title}
            </span>
            <span className="mt-1 block text-xs tracking-widest text-muted">
              {story.place}・{story.opponent_name}
            </span>
            {statsLine && (
              <span className="mt-1 block text-[12px] leading-snug tracking-wide text-muted">
                {statsLine}
              </span>
            )}
            {typeof bestLines === 'number' && (
              <span className="mt-1 block text-xs tracking-widest text-muted">
                最短：{bestLines} 句
              </span>
            )}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setEndingsDialogStory(story)}
          aria-label={`查看「${story.title}」結局進度與觸發條件`}
          title="查看結局紀錄"
          className="mt-[18px] inline-flex shrink-0 items-center gap-1.5 px-2 py-2 transition-opacity hover:opacity-65 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          {ENDING_ORDER.map((kind) => {
            const isUnlocked = unlocked.includes(kind);
            return (
              <span
                key={kind}
                aria-hidden="true"
                className={`h-[6px] w-[6px] rounded-full border ${
                  isUnlocked
                    ? 'border-ink bg-ink'
                    : 'border-[#c4c4bd] bg-transparent'
                }`}
              />
            );
          })}
        </button>
      </li>
    );
  }

  return (
    <div className="relative min-h-[100dvh] bg-paper text-ink">
      <InkBackgroundCanvas scene={currentInkScene} />

      <div className="relative z-10 min-h-[100dvh]">
        {view === 'lobby' && (
          <main className="mx-auto flex min-h-[100dvh] max-w-6xl flex-col justify-between px-6 py-10 sm:px-10 md:px-14 lg:py-14">
            <div className="mb-8 flex justify-end">{RightControls}</div>

            <div className="grid flex-1 items-start gap-12 lg:grid-cols-12 lg:gap-16">
              {/* Left 5 columns: Title and thin-line grouped vertical menu */}
              <section className="flex flex-col lg:col-span-5 lg:sticky lg:top-16">
                <div>
                  <h1 className="font-kai text-5xl tracking-[0.18em] text-ink sm:text-6xl">
                    動搖
                  </h1>
                  <p className="mt-5 max-w-[24em] text-base leading-relaxed text-muted">
                    沒有預設選項，只有五次開口的機會。靠說服、交易或洞察動搖對手的決定，同時避開禁忌與字面暗門。
                  </p>
                </div>

                <nav aria-label="選擇題目" className="mt-10 space-y-8">
                  <div>
                    <h2 className="mb-2 text-xs tracking-[0.22em] text-muted">
                      故事
                    </h2>
                    <ul className="divide-y divide-rule border-t border-rule">
                      {storyItems.map(renderLobbyItem)}
                    </ul>
                  </div>

                  <div>
                    <h2 className="mb-2 text-xs tracking-[0.22em] text-muted">
                      話術
                    </h2>
                    <ul className="divide-y divide-rule border-t border-rule">
                      {scriptItems.map(renderLobbyItem)}
                    </ul>
                  </div>

                  <div className="border-t border-rule pt-5">
                    <h2 className="text-xs tracking-[0.22em] text-muted">
                      投稿
                    </h2>
                    <p className="mt-2 text-xs leading-relaxed text-muted">
                      玩家投稿題目會陸續收錄於此。
                    </p>
                    <button
                      type="button"
                      onClick={openPromptSubmit}
                      className="mt-3 text-xs tracking-wider text-ink underline decoration-rule underline-offset-4 transition-colors hover:decoration-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                    >
                      提交你想練習的題目
                    </button>
                  </div>
                </nav>
              </section>

              {/* Right 7 columns: Selected story focus */}
              <article className="border-t border-rule pt-8 lg:col-span-7 lg:border-l lg:border-t-0 lg:pl-14 lg:pt-2">
                <p className="text-xs tracking-[0.2em] text-muted">
                  {selectedStory.category === 'script'
                    ? `話術・${selectedStory.place}・對手：${selectedStory.opponent_name}`
                    : `第${selectedStory.order}幕・${selectedStory.place}・對手：${selectedStory.opponent_name}`}
                </p>

                <h2 className="headline-balance mt-4 font-kai text-3xl tracking-wide text-ink sm:text-4xl">
                  {selectedStory.title}
                </h2>

                {selectedStatsLine && (
                  <p className="mt-3 text-[12px] tracking-wide text-muted">
                    {selectedStatsLine}
                  </p>
                )}

                <p className="reading-prose mt-7 text-base leading-[1.9] text-muted">
                  {selectedStory.opening_stage}
                </p>

                <div className="mt-9 space-y-6 border-y border-rule py-7">
                  <div>
                    <h3 className="text-xs tracking-[0.18em] text-muted">
                      {selectedStory.category === 'script'
                        ? '此題目的'
                        : '此幕目的'}
                    </h3>
                    <p className="reading-prose mt-2 text-base leading-relaxed text-ink">
                      {selectedStory.goal}
                    </p>
                  </div>

                  <div>
                    <h3 className="text-xs tracking-[0.18em] text-ochre">
                      禁忌紅線
                    </h3>
                    <p className="reading-prose mt-2 text-base leading-relaxed text-ochre">
                      {selectedStory.redline}
                    </p>
                  </div>
                </div>

                <div className="mt-9 flex flex-wrap items-center gap-6">
                  <button
                    ref={startButtonRef}
                    type="button"
                    onClick={() => startStory(selectedStory)}
                    className="ink-button"
                  >
                    開始這一段對話
                  </button>
                  <span className="text-xs tracking-widest text-muted">
                    每局重新開局
                    <span className="hidden lg:inline">
                      ・雙擊題目亦可直接進入
                    </span>
                  </span>
                </div>
              </article>
            </div>

            <footer className="mt-14 flex flex-col items-start gap-3 border-t border-rule pt-6 text-xs leading-relaxed text-muted sm:flex-row sm:items-center sm:justify-between sm:gap-6">
              <span>預設繁體中文書面語；輸入廣東話時對方會自動轉為口語回應。</span>
              <button
                type="button"
                onClick={openFeedback}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-muted transition-colors hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
              >
                <MessageSquare
                  className="h-3.5 w-3.5"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span>意見回饋</span>
              </button>
            </footer>
          </main>
        )}

        {view === 'initializing' && (
          <main className="mx-auto flex min-h-[100dvh] max-w-[44rem] flex-col items-center justify-center px-6 text-center">
            <p className="font-kai text-xl tracking-[0.14em] text-ink">
              {activeStory.loading_text}
            </p>
          </main>
        )}

        {view === 'dialogue' && (
          <div className="flex min-h-[100dvh] flex-col">
            {/* Minimal top bar: back, title, sound toggle ONLY */}
            <header className="sticky top-0 z-20 border-b border-rule bg-paper">
              <div className="mx-auto flex max-w-[44rem] items-center justify-between gap-3 px-4 py-4 sm:gap-4 sm:px-8">
                <button
                  type="button"
                  onClick={backToLobby}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-sm text-muted transition-colors hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                >
                  <ArrowLeft
                    className="h-4 w-4"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <span>回大廳</span>
                </button>

                <div className="min-w-0 truncate text-center font-kai text-base text-ink sm:text-lg">
                  {activeStory.title}
                </div>

                {RightControls}
              </div>
            </header>

            {/* Pure screenplay transcript */}
            <main className="mx-auto flex w-full max-w-[44rem] flex-1 flex-col px-5 pb-8 pt-8 sm:px-8 sm:pt-12">
              <div className="space-y-8" aria-live="polite">
                {transcript.map((entry, idx) => {
                  if (entry.kind === 'stage') {
                    return (
                      <p
                        key={entry.id}
                        className="reading-prose border-l border-rule pl-4 text-sm leading-[1.9] text-muted"
                      >
                        {entry.text}
                      </p>
                    );
                  }

                  if (entry.kind === 'opponent') {
                    const isLatest = idx === lastOpponentIndex;
                    return (
                      <section key={entry.id} className="space-y-2">
                        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-muted">
                          <span className="tracking-[0.16em] text-ink">
                            {entry.speaker}
                          </span>
                          <span>{isLatest ? mood : entry.mood}</span>
                          {isLatest && (
                            <>
                              <span className="text-rule" aria-hidden="true">
                                ｜
                              </span>
                              <span
                                className={`font-kai tracking-wider ${
                                  isFinished ? 'text-muted' : 'text-ink'
                                }`}
                              >
                                {formatRemainingText(displayedTurns, isFinished)}
                              </span>
                            </>
                          )}
                        </div>
                        {entry.action && (
                          <p className="reading-prose text-sm leading-[1.8] text-muted">
                            （{entry.action}）
                          </p>
                        )}
                        <p className="reading-prose font-kai text-[1.1875rem] leading-[1.95] text-ink sm:text-[1.25rem]">
                          {formatDialogueLine(entry.text)}
                        </p>
                      </section>
                    );
                  }

                  return (
                    <section key={entry.id} className="space-y-1.5 pl-6 sm:pl-10">
                      <div className="flex items-baseline gap-3 text-xs text-muted">
                        <span className="tracking-[0.16em]">你</span>
                        <span>第{CHINESE_NUMERALS[entry.turn] ?? entry.turn}句</span>
                        {entry.ruleBroken && (
                          <span className="text-ochre">
                            {(entry.ruleBrokenTotal ?? 0) >= 2
                              ? '再度觸犯禁忌'
                              : '觸犯禁忌一次'}
                          </span>
                        )}
                      </div>
                      <p className="reading-prose text-base leading-[1.85] text-ink">
                        {entry.text}
                      </p>
                    </section>
                  );
                })}

                {submitting && (
                  <p className="text-sm tracking-widest text-muted">
                    {activeStory.opponent_name}正在斟酌……
                  </p>
                )}

                <div ref={transcriptEndRef} />
              </div>

              {/* Known ammo strip above sticky composer */}
              {!isFinished && (
                <section className="mt-10 border-t border-rule pt-5">
                  <button
                    type="button"
                    onClick={() => setShowAmmo((prev) => !prev)}
                    aria-expanded={showAmmo}
                    className="flex w-full items-center justify-between text-start text-xs tracking-[0.16em] text-muted transition-colors hover:text-ink"
                  >
                    <span>已知手牌</span>
                    <span className="inline-flex items-center gap-1">
                      <span>{showAmmo ? '收起' : '展開'}</span>
                      {showAmmo ? (
                        <ChevronUp
                          className="h-3.5 w-3.5"
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                      ) : (
                        <ChevronDown
                          className="h-3.5 w-3.5"
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                      )}
                    </span>
                  </button>
                  {showAmmo && (
                    <ul className="mt-3 space-y-2 text-sm leading-relaxed text-muted">
                      {activeAmmo.map((item, idx) => (
                        <li key={idx} className="flex gap-2.5">
                          <span className="font-kai shrink-0 text-ink/70">
                            {CHINESE_NUMERALS[idx + 1] ?? idx + 1}、
                          </span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="mt-3 text-xs leading-relaxed text-ochre">
                    禁忌：{activeStory.redline}
                  </p>
                </section>
              )}
            </main>

            {/* Sticky bottom composer bar */}
            <div className="sticky bottom-0 z-20 border-t border-rule bg-paper">
              <div className="mx-auto max-w-[44rem] px-5 pb-[max(1.125rem,env(safe-area-inset-bottom))] pt-3.5 sm:px-8">
                {isFinished ? (
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <button
                      type="button"
                      onClick={() => startStory(activeStory)}
                      className="inline-flex items-center gap-1.5 text-sm text-muted transition-colors hover:text-ink"
                    >
                      <RotateCcw
                        className="h-3.5 w-3.5"
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
                      <span>重來一次</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setView('ending');
                        window.scrollTo({ top: 0, behavior: 'auto' });
                      }}
                      className="ink-button"
                    >
                      看結局
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <form
                      ref={composerFormRef}
                      onSubmit={submitLine}
                      className="flex flex-col gap-3 sm:flex-row sm:items-end"
                    >
                      <div className="min-w-0 flex-1">
                        <label htmlFor={inputId} className="sr-only-label">
                          寫下你的第{CHINESE_NUMERALS[Math.min(TOTAL_TURNS, completedTurns + 1)] ?? completedTurns + 1}句話
                        </label>
                        <textarea
                          ref={textareaRef}
                          id={inputId}
                          value={draft}
                          onChange={handleDraftChange}
                          onKeyDown={handleComposerKeyDown}
                          disabled={submitting}
                          maxLength={400}
                          placeholder={
                            submitting
                              ? `${activeStory.opponent_name}正在斟酌……`
                              : `寫下你的第${CHINESE_NUMERALS[Math.min(TOTAL_TURNS, completedTurns + 1)] ?? completedTurns + 1}句話……`
                          }
                          className="underline-composer py-2.5 pl-3 pr-2"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={submitting || !draft.trim()}
                        className="ink-button shrink-0 self-end"
                      >
                        {submitting ? '斟酌中……' : '說出口'}
                      </button>
                    </form>

                    {errorText && (
                      <p role="alert" className="text-sm text-ochre">
                        {errorText}
                      </p>
                    )}

                    <div className="flex items-center justify-between pt-0.5 text-xs text-muted">
                      <button
                        type="button"
                        onClick={() => startStory(activeStory)}
                        disabled={submitting}
                        className="inline-flex items-center gap-1.5 transition-colors hover:text-ink disabled:opacity-40"
                      >
                        <RotateCcw
                          className="h-3.5 w-3.5"
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                        <span>重來一次</span>
                      </button>

                      <button
                        type="button"
                        onClick={finishEarly}
                        disabled={submitting}
                        className="inline-flex items-center gap-1.5 transition-colors hover:text-ink disabled:opacity-40"
                      >
                        <Square
                          className="h-3 w-3"
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                        <span>提前結束這段對話</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {view === 'ending' && ending && (
          <main className="mx-auto max-w-[44rem] px-5 py-12 sm:px-8 sm:py-16">
            <div className="flex items-center justify-between gap-3 border-b border-rule pb-5 text-sm">
              <button
                type="button"
                onClick={backToLobby}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-muted transition-colors hover:text-ink"
              >
                <ArrowLeft
                  className="h-4 w-4"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span>回大廳</span>
              </button>
              <span className="min-w-0 truncate font-kai text-muted">
                {activeStory.title}
              </span>
              {RightControls}
            </div>

            <header className="mt-10 space-y-3">
              <p className="text-xs tracking-[0.2em] text-muted">
                終局・{ending.subtitle}
              </p>
              <h1
                className={`headline-balance font-kai text-4xl tracking-[0.12em] sm:text-5xl ${
                  ending.wasRuleBroken ? 'text-ochre' : 'text-ink'
                }`}
              >
                {ending.title}
              </h1>
              {(ending.kind === 'win' || ending.kind === 'pyrrhic') &&
                !ending.isEarlyExit && (
                  <p className="flex flex-wrap items-center gap-2.5 pt-1 text-sm tracking-wider text-muted">
                    <span>用 {ending.linesUsed} 句動搖了他</span>
                    {isNewRecord && (
                      <span className="border border-ochre px-1.5 py-0.5 text-[11px] tracking-[0.16em] text-ochre">
                        新紀錄
                      </span>
                    )}
                  </p>
                )}
              <p className="reading-prose pt-4 font-kai text-[1.1875rem] leading-[1.95] text-ink">
                {ending.epilogue}
              </p>
            </header>

            {/* Minimal prompt submission entry */}
            <div className="mt-8 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2 border-t border-rule pt-5 text-xs text-muted">
              <span>你最近有哪一句話，最難說出口？</span>
              <button
                type="button"
                onClick={openPromptSubmit}
                className="text-ink underline decoration-rule underline-offset-4 transition-colors hover:decoration-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
              >
                匿名提供題目
              </button>
            </div>

            {/* Truth dossier */}
            <section className="mt-12 space-y-6 border-y border-rule py-8">
              <div>
                <h2 className="text-xs tracking-[0.18em] text-muted">
                  對手真正的執念
                </h2>
                <p className="reading-prose mt-2 text-base leading-[1.85] text-ink">
                  {ending.hiddenAgenda}
                </p>
              </div>
              <div>
                <h2 className="text-xs tracking-[0.18em] text-ochre">
                  暗藏的字面暗門
                </h2>
                <p className="reading-prose mt-2 text-base leading-[1.85] text-ink">
                  {ending.trapClause}
                </p>
                <p className="mt-2 text-xs text-muted">
                  此局結果：
                  {ending.caughtTrap ? '已成功識破並封堵' : '未能完全封堵'}
                  {ending.ruleBrokenCount > 0
                    ? `・觸犯禁忌 ${CHINESE_NUMERALS[ending.ruleBrokenCount] ?? ending.ruleBrokenCount} 次`
                    : '・未曾觸犯禁忌'}
                </p>
              </div>
            </section>

            {/* Turn-by-turn script review */}
            {evaluationsWithTags.length > 0 && (
              <section className="mt-12">
                <h2 className="font-kai text-2xl tracking-wider text-ink">
                  剛才的對話回顧
                </h2>
                <ol className="mt-6 divide-y divide-rule border-t border-rule">
                  {evaluationsWithTags.map(({ item, trapLabel }) => (
                    <li key={item.turn} className="py-6">
                      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                        <span className="tracking-[0.16em] text-muted">
                          第{CHINESE_NUMERALS[item.turn] ?? item.turn}句・神情「{item.mood}」
                        </span>
                        <div className="flex flex-wrap items-center gap-3">
                          {trapLabel && (
                            <span className={trapLabel.className}>
                              {trapLabel.text}
                            </span>
                          )}
                          {item.ruleBroken && (
                            <span className="text-ochre">觸犯禁忌</span>
                          )}
                          <span
                            className={
                              item.delta < 0 ? 'text-ochre' : 'text-muted'
                            }
                          >
                            {formatDeltaLabel(item.delta)}
                          </span>
                        </div>
                      </div>
                      <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <p className="reading-prose text-base leading-relaxed text-ink">
                          你：「{item.userMessage}」
                        </p>
                        {item.note && (
                          <span className="text-xs tracking-wide text-muted">
                            {item.note}
                          </span>
                        )}
                      </div>
                      {item.action && (
                        <p className="reading-prose mt-2 text-sm leading-relaxed text-muted">
                          （{item.action}）
                        </p>
                      )}
                      <p className="reading-prose mt-1.5 font-kai text-base leading-relaxed text-muted">
                        {activeStory.opponent_name}：{formatDialogueLine(item.line)}
                      </p>
                      <p className="reading-prose mt-3 border-l border-rule pl-3 text-sm leading-relaxed text-muted">
                        批註：{item.marginNote}
                      </p>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            <div className="mt-12 flex flex-wrap items-center justify-between gap-6 border-t border-rule pt-8">
              <div className="flex flex-wrap items-center gap-6">
                <button
                  type="button"
                  onClick={() => startStory(activeStory)}
                  className="ink-button"
                >
                  重演這一幕
                </button>
                <button
                  type="button"
                  onClick={copyShareResult}
                  className="inline-flex items-center gap-1.5 text-sm text-muted underline decoration-rule underline-offset-4 transition-colors hover:text-ink hover:decoration-ink"
                >
                  {copiedShare ? (
                    <Check
                      className="h-3.5 w-3.5"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                  ) : (
                    <Copy
                      className="h-3.5 w-3.5"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                  )}
                  <span>{copiedShare ? '已複製' : '複製結果'}</span>
                </button>
                <button
                  type="button"
                  onClick={backToLobby}
                  className="text-sm text-muted underline decoration-rule underline-offset-4 transition-colors hover:text-ink hover:decoration-ink"
                >
                  換一幕試試
                </button>
              </div>

              <button
                type="button"
                onClick={openFeedback}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs text-muted transition-colors hover:text-ink"
              >
                <MessageSquare
                  className="h-3.5 w-3.5"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span>意見回饋</span>
              </button>
            </div>
          </main>
        )}

        <FeedbackDialog
          open={feedbackOpen}
          mode={feedbackMode}
          storyId={view === 'lobby' ? selectedStory.id : activeStory.id}
          onClose={() => setFeedbackOpen(false)}
        />

        <EndingsDialog
          story={endingsDialogStory}
          unlocked={
            endingsDialogStory
              ? unlockedEndingsMap[endingsDialogStory.id] ?? []
              : []
          }
          bestLines={
            endingsDialogStory ? bestLinesMap[endingsDialogStory.id] : undefined
          }
          onClose={() => setEndingsDialogStory(null)}
        />

        <AdminModal
          open={adminOpen}
          authenticated={adminAuthed}
          onAuthChange={setAdminAuthed}
          liveDebug={{
            inSession: view === 'dialogue' || view === 'ending',
            storyTitle: activeStory.title,
            variantId: sessionData?.variantId,
            completedTurns,
            score,
            caughtTrap,
            ruleBrokenCount,
            mood,
            hiddenAgenda: sessionData?.hidden_agenda || '',
            trapClause: sessionData?.trap_clause || '',
          }}
          onResetLocalProgress={resetLocalProgress}
          onClose={() => setAdminOpen(false)}
        />
      </div>
    </div>
  );
}
