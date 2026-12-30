export type StoryId = 'ferry' | 'phone' | 'bus';

export type EndingKind = 'broken' | 'perfect' | 'narrow' | 'failed';

export interface StoryEndingCopy {
  title: string;
  subtitle: string;
  epilogue: string;
}

export interface SessionData {
  player_ammo: [string, string, string];
  hidden_agenda: string;
  trap_clause: string;
  opening_line: string;
  seed_angle?: string;
}

export interface SessionInitResponse extends SessionData {
  storyId: StoryId;
  fallback: boolean;
}

export interface StoryDefinition {
  id: StoryId;
  order: string;
  title: string;
  place: string;
  opponent_name: string;
  goal: string;
  redline: string;
  loading_text: string;
  seed_angles: string[];
  player_ammo: [string, string, string];
  hidden_agenda: string;
  trap_clause: string;
  opening_stage: string;
  opening_line: string;
  turn3_twist: string;
  turn3_twist_swayed: string;
  endings: Record<EndingKind, StoryEndingCopy>;
}

/** Public subset sent to the lobby/client. */
export interface PublicStoryDefinition {
  id: StoryId;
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
  caughtTrap: boolean;
  ruleBrokenCount: number;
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
