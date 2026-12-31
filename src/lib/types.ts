export type StoryId = 'ferry' | 'phone' | 'bus' | 'borrow' | 'overtime';

export type StoryCategory = 'story' | 'script';

export type EndingKind = 'win' | 'pyrrhic' | 'invert' | 'fail';

export interface StoryPublicStats {
  plays: number;
  winRate: number;
  avgLines: number | null;
}

export interface StoryEndingCopy {
  title: string;
  subtitle: string;
  epilogue: string;
}

export interface StoryVariant {
  id: string;
  seed_angle: string;
  player_ammo: [string, string, string];
  hidden_agenda: string;
  trap_clause: string;
  opening_hint: string;
  opening_line: string;
  turn3_twist: string;
  turn3_twist_swayed: string;
}

export interface SessionData {
  variantId?: string;
  player_ammo: [string, string, string];
  hidden_agenda: string;
  trap_clause: string;
  opening_hint?: string;
  opening_line: string;
  seed_angle?: string;
  turn3_twist?: string;
  turn3_twist_swayed?: string;
}

export interface SessionInitResponse extends SessionData {
  storyId: StoryId;
  variantId: string;
  fallback: boolean;
}

export interface StoryDefinition {
  id: StoryId;
  category: StoryCategory;
  order: string;
  title: string;
  place: string;
  opponent_name: string;
  goal: string;
  redline: string;
  loading_text: string;
  invert_hint: string;
  opening_stage: string;
  variants: [StoryVariant, StoryVariant, StoryVariant];
  endings: Record<EndingKind, StoryEndingCopy>;
  broken_ending: StoryEndingCopy;
}

/** Public subset sent to the lobby/client (no hidden_agenda, trap_clause, or invert_hint). */
export interface PublicStoryDefinition {
  id: StoryId;
  category: StoryCategory;
  order: string;
  title: string;
  place: string;
  opponent_name: string;
  goal: string;
  redline: string;
  loading_text: string;
  player_ammo: [string, string, string];
  opening_stage: string;
  opening_line: string;
  turn3_twist: string;
  turn3_twist_swayed: string;
}

export interface HistoryEntry {
  role: 'model' | 'user';
  text: string;
}

export interface TurnRequest {
  storyId: StoryId;
  turn: number;
  score: number;
  caughtTrap: boolean;
  ruleBrokenCount: number;
  previous_mood?: string;
  history: HistoryEntry[];
  userMessage: string;
  session?: Partial<SessionData>;
}

export interface TurnEvaluation {
  turn: number;
  userMessage: string;
  action: string;
  line: string;
  mood: string;
  delta: -1 | 0 | 1 | 2;
  ruleBroken: boolean;
  caughtTrap: boolean;
  note: string;
  marginNote: string;
}

export interface EndingReveal {
  kind: EndingKind;
  title: string;
  subtitle: string;
  epilogue: string;
  hiddenAgenda: string;
  trapClause: string;
  finalScore: number;
  linesUsed: number;
  caughtTrap: boolean;
  ruleBrokenCount: number;
  wasRuleBroken?: boolean;
  isEarlyExit?: boolean;
}

export interface TurnResponse {
  turn: number;
  action: string;
  line: string;
  mood: string;
  turn_twist: string;
  delta: -1 | 0 | 1 | 2;
  rule_broken: boolean;
  caught_trap: boolean;
  invert_triggered: boolean;
  note: string;
  margin_note: string;
  nextScore: number;
  nextCaughtTrap: boolean;
  nextRuleBrokenCount: number;
  isFinished: boolean;
  ending: EndingReveal | null;
}

export type TranscriptEntry =
  | { id: string; kind: 'stage'; text: string }
  | {
      id: string;
      kind: 'opponent';
      speaker: string;
      action?: string;
      text: string;
      mood?: string;
    }
  | {
      id: string;
      kind: 'player';
      text: string;
      turn: number;
      ruleBroken?: boolean;
      ruleBrokenTotal?: number;
    };
