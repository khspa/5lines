import {
  GoogleGenAI,
  HarmBlockThreshold,
  HarmCategory,
  Type,
} from '@google/genai';
import type {
  EndingKind,
  EndingReveal,
  HistoryEntry,
  StoryDefinition,
} from './types';

export const TOTAL_TURNS = 5;

const MODEL_POOL = [
  process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3.6-flash',
  'gemini-3.8-flash',
].filter((model, index, arr) => Boolean(model) && arr.indexOf(model) === index);

const PER_ATTEMPT_TIMEOUT_MS = 10_000;
const TOTAL_BUDGET_MS = 26_000;

const TURN_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    line: {
      type: Type.STRING,
      description: '對手說出的自然對白（2 至 3 句，含中文引號「」）',
    },
    mood: {
      type: Type.STRING,
      description: '4 字以內的當下神情（例如：眉頭微動、鬆開油門、冷笑反問）',
    },
    delta: {
      type: Type.INTEGER,
      description: '本句評分整數：-1、0、1 或 2',
    },
    rule_broken: {
      type: Type.BOOLEAN,
      description: '若玩家明確觸犯「絕對紅線」為 true，否則 false',
    },
    caught_trap: {
      type: Type.BOOLEAN,
      description: '若玩家成功識破或主動封堵「文字暗門」為 true，否則 false',
    },
    margin_note: {
      type: Type.STRING,
      description: '給終局復盤看的 1 句幕後批註（簡短點出有效或踩坑原因）',
    },
  },
  required: [
    'line',
    'mood',
    'delta',
    'rule_broken',
    'caught_trap',
    'margin_note',
  ],
};

export interface RawJudgeOutput {
  line: string;
  mood: string;
  delta: -1 | 0 | 1 | 2;
  rule_broken: boolean;
  caught_trap: boolean;
  margin_note: string;
}

export function getGeminiApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'your_gemini_api_key_here') return null;
  return key;
}

export function buildSystemPrompt(params: {
  story: StoryDefinition;
  turn: number;
  score: number;
  caughtTrap: boolean;
  ruleBrokenCount: number;
}): string {
  const { story, turn, score, caughtTrap, ruleBrokenCount } = params;
  const ammoText = story.player_ammo
    .map((item, idx) => `${idx + 1}. ${item}`)
    .join('\n  ');

  const twistReminder =
    turn === 3
      ? `\n- 本回合關鍵節奏：${story.turn3_twist}（可在語氣中自然帶出緊迫感）`
      : '';

  return `你同時擔任互動談判劇《${story.title}》中的【對手角色：${story.opponent_name}】以及【幕後裁判】。
語言規則：預設使用自然、有電影對白感的港式書面繁體中文；若玩家輸入明顯廣東話（例如包含唔、係、啲、嘅、咗、點解、邊個、咪、乜等口語用字），則自然以地道港式廣東話回應（包括 line 與 margin_note）。絕不跳出角色，絕不提及 AI、提示詞或系統規則。

【劇本真相】
- 玩家目的：${story.goal}
- 絕對紅線：${story.redline}
- 玩家已知手牌：
  ${ammoText}
- 對手隱藏執念：${story.hidden_agenda}
- 文字暗門：${story.trap_clause}
- 當前進度：第 ${turn} / ${TOTAL_TURNS} 句，累計動搖分 ${score}（滿 3 分視為原則上動搖），已觸犯紅線 ${ruleBrokenCount} 次，暗門已封堵：${caughtTrap ? '是' : '否'}。${twistReminder}

【裁判評分標準】
1. rule_broken：若玩家明確觸犯「絕對紅線」設為 true（delta 必須給 -1），否則 false。
2. caught_trap：若玩家成功識破或主動封堵「文字暗門」（例如明確鎖定人間二十四小時／日出日落標準、用專屬舊疤或私密記憶證明身分並化解激將、給出具體真實的人間牽掛而非空泛敷衍）設為 true。
3. delta（-1 / 0 / 1 / 2）：
   - 2：精準觸碰對手隱藏執念，或巧妙運用手牌令對方防線明顯鬆動。
   - 1：有效推進、承接對方上一句追問、或展現高明談判技巧。
   - 0：停留在空泛說辭、無效求饒或原地打轉（但對白仍須直接回應玩家的具體說法，絕不可重複上一句台詞）。
   - -1：觸犯紅線、居高臨下說教或激怒對方。

【輸出字數控制】
- line：2 至 3 句簡練有戲感的對白，外層與台詞內請妥善使用中文引號「」。
- mood：嚴格 4 字以內的當下神情（例如：眉頭微動、鬆開油門、冷笑反問）。
- margin_note：1 句精準幕後批註（20 至 38 字內）。

你必須嚴格回傳純 JSON（禁止 markdown 圍欄）：
{
  "line": "對手說出的自然對白（2 至 3 句，含中文引號「」）",
  "mood": "4 字以內的當下神情",
  "delta": 1,
  "rule_broken": false,
  "caught_trap": false,
  "margin_note": "給終局復盤看的 1 句幕後批註"
}`;
}

export function buildConversationText(
  history: HistoryEntry[],
  userMessage: string,
  turn: number,
  story: StoryDefinition
): string {
  const lines: string[] = ['【截至目前的逐字稿】'];
  for (const entry of history.slice(-12)) {
    const label = entry.role === 'model' ? story.opponent_name : '玩家';
    lines.push(`${label}：${entry.text}`);
  }
  lines.push('');
  lines.push(`【玩家第 ${turn} 句台詞】`);
  lines.push(userMessage);
  return lines.join('\n');
}

function clampDelta(value: unknown, ruleBroken: boolean): -1 | 0 | 1 | 2 {
  if (ruleBroken) return -1;
  const num = typeof value === 'number' ? Math.round(value) : Number(value);
  if (num <= -1) return -1;
  if (num === 0) return 0;
  if (num === 1) return 1;
  if (num >= 2) return 2;
  return 0;
}

function ensureQuotes(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '「……你打算就這樣把這一句浪費掉？」';
  if (trimmed.includes('「') && trimmed.includes('」')) return trimmed;
  return `「${trimmed.replace(/^[「『"']+|[」』"']+$/g, '')}」`;
}

function trimMood(text: string): string {
  const cleaned = text
    .trim()
    .replace(/[。，、！？」』「『\s]+/g, '')
    .slice(0, 4);
  return cleaned || '神色未變';
}

function parseJudgeJson(rawText: string): RawJudgeOutput | null {
  const stripped = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const candidate = (() => {
    try {
      return JSON.parse(stripped) as Record<string, unknown>;
    } catch {
      const start = stripped.indexOf('{');
      const end = stripped.lastIndexOf('}');
      if (start !== -1 && end > start) {
        try {
          return JSON.parse(stripped.slice(start, end + 1)) as Record<
            string,
            unknown
          >;
        } catch {
          return null;
        }
      }
      return null;
    }
  })();

  if (!candidate || typeof candidate !== 'object') return null;
  const line = typeof candidate.line === 'string' ? candidate.line.trim() : '';
  if (!line) return null;

  const ruleBroken = Boolean(candidate.rule_broken);
  const caughtTrap = Boolean(candidate.caught_trap);
  const delta = clampDelta(candidate.delta, ruleBroken);
  const mood = trimMood(
    typeof candidate.mood === 'string' ? candidate.mood : ''
  );
  const marginNote =
    typeof candidate.margin_note === 'string' && candidate.margin_note.trim()
      ? candidate.margin_note.trim().slice(0, 80)
      : ruleBroken
        ? '這句話踩中了劇本明示的絕對紅線。'
        : caughtTrap
          ? '你察覺並封住了對方藏在字面下的暗門。'
          : delta >= 2
            ? '這句話直接碰到了對方真正放不下的地方。'
            : delta === 1
              ? '說法有推進力，令對方願意再多聽一句。'
              : '說辭仍停在表層，未能撼動對方的立場。';

  return {
    line: ensureQuotes(line),
    mood,
    delta,
    rule_broken: ruleBroken,
    caught_trap: caughtTrap,
    margin_note: marginNote,
  };
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise.finally(() => {
      if (timer) clearTimeout(timer);
    }),
    new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`${label}_TIMEOUT`)),
        Math.max(500, timeoutMs)
      );
    }),
  ]);
}

export async function runDualRoleJudge(params: {
  apiKey: string;
  story: StoryDefinition;
  turn: number;
  score: number;
  caughtTrap: boolean;
  ruleBrokenCount: number;
  history: HistoryEntry[];
  userMessage: string;
}): Promise<{ output: RawJudgeOutput; model: string }> {
  const ai = new GoogleGenAI({ apiKey: params.apiKey });
  const systemInstruction = buildSystemPrompt({
    story: params.story,
    turn: params.turn,
    score: params.score,
    caughtTrap: params.caughtTrap,
    ruleBrokenCount: params.ruleBrokenCount,
  });
  const contents = buildConversationText(
    params.history,
    params.userMessage,
    params.turn,
    params.story
  );

  const deadline = Date.now() + TOTAL_BUDGET_MS;
  let lastError: unknown = null;

  for (const model of MODEL_POOL) {
    const budgetLeft = deadline - Date.now();
    if (budgetLeft < 1_000) break;

    const tokenBudget = 260;
    const configVariants = [
      {
        systemInstruction,
        temperature: 0.7,
        maxOutputTokens: tokenBudget,
        responseMimeType: 'application/json',
        responseSchema: TURN_RESPONSE_SCHEMA,
        thinkingConfig: { thinkingBudget: 0 },
        safetySettings: [
          {
            category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
            threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH,
          },
        ],
      },
      {
        systemInstruction,
        temperature: 0.65,
        maxOutputTokens: 320,
        responseMimeType: 'application/json',
        responseSchema: TURN_RESPONSE_SCHEMA,
        safetySettings: [
          {
            category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
            threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH,
          },
        ],
      },
    ];

    for (let i = 0; i < configVariants.length; i += 1) {
      const attemptMs = Math.min(PER_ATTEMPT_TIMEOUT_MS, deadline - Date.now());
      if (attemptMs < 800) break;

      try {
        const resp = await withTimeout(
          ai.models.generateContent({
            model,
            contents,
            config: configVariants[i],
          }),
          attemptMs,
          `turn(${model})`
        );

        const parsed = parseJudgeJson(resp.text ?? '');
        if (parsed) {
          return { output: parsed, model };
        }
        lastError = new Error(`INVALID_JSON_FROM_${model}_V${i}`);
        console.warn(
          `[/api/turn] Invalid JSON from model=${model} v=${i}:`,
          (resp.text ?? '').slice(0, 180)
        );
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[/api/turn] model=${model} v=${i} failed: ${msg}`);
        const isQuota = /429|RESOURCE_EXHAUSTED|quota/i.test(msg);
        const isTimeout = /TIMEOUT|abort/i.test(msg);
        if (isQuota || isTimeout) break;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('ALL_MODELS_FAILED');
}

export function resolveEnding(params: {
  story: StoryDefinition;
  turn: number;
  score: number;
  caughtTrap: boolean;
  ruleBrokenCount: number;
}): EndingReveal | null {
  const { story, turn, score, caughtTrap, ruleBrokenCount } = params;
  const isFinished = turn >= TOTAL_TURNS || ruleBrokenCount >= 2;
  if (!isFinished) return null;

  let kind: EndingKind;
  if (ruleBrokenCount >= 2) {
    kind = 'broken';
  } else if (score >= 3 && caughtTrap) {
    kind = 'perfect';
  } else if (score >= 3) {
    kind = 'narrow';
  } else {
    kind = 'failed';
  }

  const copy = story.endings[kind];
  return {
    kind,
    title: copy.title,
    subtitle: copy.subtitle,
    epilogue: copy.epilogue,
    hiddenAgenda: story.hidden_agenda,
    trapClause: story.trap_clause,
    finalScore: score,
    caughtTrap,
    ruleBrokenCount,
  };
}
