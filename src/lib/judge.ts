import {
  GoogleGenAI,
  HarmBlockThreshold,
  HarmCategory,
  ThinkingLevel,
  Type,
} from '@google/genai';
import { pickStoryVariant } from './stories';
import type {
  EndingKind,
  EndingReveal,
  HistoryEntry,
  SessionData,
  StoryDefinition,
  StoryVariant,
} from './types';

export const TOTAL_TURNS = 5;

const INIT_MODEL_POOL = [
  'gemini-3.1-flash-lite',
  process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite',
  'gemini-3.5-flash-lite',
].filter((model, index, arr) => Boolean(model) && arr.indexOf(model) === index);

const INIT_PER_MODEL_TIMEOUT_MS = 3_500;
const INIT_TIMEOUT_MS = 7_500;

const MODEL_POOL = [
  process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3.6-flash',
  'gemini-3.8-flash',
].filter((model, index, arr) => Boolean(model) && arr.indexOf(model) === index);

const PER_ATTEMPT_TIMEOUT_MS = 6_500;
const TOTAL_BUDGET_MS = 24_000;

// Match unambiguous Cantonese colloquial characters and multi-character expressions
// without false-positiving on written Chinese words containing 度、個、點、解、緊、樣、邊.
const CANTONESE_REGEX =
  /[唔係嘅咗啲咁咩冇喺佢哋嚟囉喎嘛㗎嘞啩乜]|點解|點樣|邊個|呢度|嗰度|嚟緊|係唔係|冇嘢|點算|點知|咁樣|嗰個|呢個/;

export function detectCantonese(userMessage: string): boolean {
  return CANTONESE_REGEX.test(userMessage);
}

export function buildLanguageRule(isCantonese: boolean): string {
  if (isCantonese) {
    return '語言規則（強制執行）：玩家剛才使用了廣東話！本回合 line 必須以自然、克制、帶電影感的地道香港廣東話口語回應（務必自然用上唔、係、嘅、咗、啲等粵語字，切勿改回書面語；保留冷峻感，勿用輕浮網路潮語）。';
  }
  return '語言規則：嚴格使用克制、有電影台本感的現代繁體中文書面語。嚴禁出現任何粵語口語字（例如：唔、係、嘅、咗、啲、咁、咩、點解、冇、喺、佢、嚟）或輕浮網路流行語。';
}

const SESSION_INIT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    player_ammo: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '固定 3 條簡短繁體中文書面語手牌，每條 20–36 字，禁用斜線雙選項',
    },
    hidden_agenda: {
      type: Type.STRING,
      description: '1 句精準短句（45 字內），保留本局變體核心隱藏執念',
    },
    trap_clause: {
      type: Type.STRING,
      description: '1 句簡短條件（45 字內），保留本局變體核心文字暗門',
    },
    opening_line: {
      type: Type.STRING,
      description: '1–2 句純繁體中文書面語開場對白，含中文引號「」，自然藏入微弱線索',
    },
  },
  required: ['player_ammo', 'hidden_agenda', 'trap_clause', 'opening_line'],
};

const TURN_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    action: {
      type: Type.STRING,
      description:
        '對手說這句話前的 1 句簡短動作或神態旁白（無括號、無引號，可為空字串）',
    },
    line: {
      type: Type.STRING,
      description: '對手說出的純對白（僅輸出引號「」內的台詞，不可混入動作旁白）',
    },
    mood: {
      type: Type.STRING,
      description: '4 字以內的當下神情，須與上一回合區隔並符合分數走勢',
    },
    turn_twist: {
      type: Type.STRING,
      description:
        '僅在第 2 回合且尚未結束時輸出 1 句貼合當下神情與動搖程度的轉折旁白；其餘回合請輸出空字串 ""',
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
      description: '若玩家成功識破或主動封堵「本局文字暗門」為 true，否則 false',
    },
    invert_triggered: {
      type: Type.BOOLEAN,
      description:
        '僅當玩家放棄原本求放行／求停止，轉而以真誠、不觸犯紅線的態度主動提出留下、替對方承擔或陪他一起面對時為 true，否則 false',
    },
    note: {
      type: Type.STRING,
      description:
        '12 字以內的純對手內心感受（無句號；嚴禁「玩家」「觸發」「反轉結局」等系統詞與「眞」等異體字，例如「他沒想到你會留下」「防線鬆了半寸」）',
    },
    margin_note: {
      type: Type.STRING,
      description: '給終局復盤看的 1 句幕後批註（簡短點出有效或踩坑原因）',
    },
  },
  required: [
    'action',
    'line',
    'mood',
    'turn_twist',
    'delta',
    'rule_broken',
    'caught_trap',
    'invert_triggered',
    'note',
    'margin_note',
  ],
};

export interface RawJudgeOutput {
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
}

export function getGeminiApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'your_gemini_api_key_here') return null;
  return key;
}

export function getStaticSession(
  story: StoryDefinition,
  variant?: StoryVariant
): SessionData {
  const chosen = variant ?? story.variants[0];
  return {
    variantId: chosen.id,
    player_ammo: [...chosen.player_ammo] as [string, string, string],
    hidden_agenda: chosen.hidden_agenda,
    trap_clause: chosen.trap_clause,
    opening_hint: chosen.opening_hint,
    opening_line: chosen.opening_line,
    seed_angle: chosen.seed_angle,
    turn3_twist: chosen.turn3_twist,
    turn3_twist_swayed: chosen.turn3_twist_swayed,
  };
}

export function sanitizeSessionData(
  raw: unknown,
  story: StoryDefinition
): SessionData {
  const rawRecord =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  const rawVariantId =
    rawRecord && typeof rawRecord.variantId === 'string'
      ? rawRecord.variantId.trim()
      : '';
  const matchedVariant =
    story.variants.find((v) => v.id === rawVariantId) ?? story.variants[0];
  const fallback = getStaticSession(story, matchedVariant);
  if (!rawRecord) return fallback;

  const ammo = Array.isArray(rawRecord.player_ammo)
    ? rawRecord.player_ammo
        .map((item) => (typeof item === 'string' ? item.trim().slice(0, 140) : ''))
        .filter(Boolean)
    : [];

  const hiddenAgenda =
    typeof rawRecord.hidden_agenda === 'string' && rawRecord.hidden_agenda.trim()
      ? rawRecord.hidden_agenda.trim().slice(0, 260)
      : fallback.hidden_agenda;

  const trapClause =
    typeof rawRecord.trap_clause === 'string' && rawRecord.trap_clause.trim()
      ? rawRecord.trap_clause.trim().slice(0, 220)
      : fallback.trap_clause;

  const openingLine =
    typeof rawRecord.opening_line === 'string' && rawRecord.opening_line.trim()
      ? ensureQuotes(rawRecord.opening_line.trim().slice(0, 240))
      : fallback.opening_line;

  return {
    variantId: matchedVariant.id,
    player_ammo:
      ammo.length === 3
        ? ([ammo[0], ammo[1], ammo[2]] as [string, string, string])
        : fallback.player_ammo,
    hidden_agenda: hiddenAgenda,
    trap_clause: trapClause,
    opening_hint: matchedVariant.opening_hint,
    opening_line: openingLine,
    seed_angle: matchedVariant.seed_angle,
    turn3_twist: matchedVariant.turn3_twist,
    turn3_twist_swayed: matchedVariant.turn3_twist_swayed,
  };
}

function sanitizeFerryNaming(text: string, storyId: string): string {
  if (storyId !== 'ferry') return text;
  return text.replace(/冥河/g, '三渡川').replace(/冥界/g, '彼岸');
}

function buildInitPrompt(
  story: StoryDefinition,
  variant: StoryVariant
): string {
  const namingGuard =
    story.id === 'ferry'
      ? '\n- 專有名詞鐵律：渡口與河流一律稱「三渡川」，嚴禁出現「冥河」或「冥界」二字。'
      : '';

  return `你是互動談判劇《${story.title}》的開局編劇。請根據世界觀與「本局抽中的執念／暗門變體」，為同一個現代普通人主角設計一組彼此緊密呼應、克制寫實的開局手牌與開場對白。

【固定世界觀】
- 場景：${story.place}
- 對手：${story.opponent_name}
- 玩家目的：${story.goal}
- 絕對紅線：${story.redline}${namingGuard}

【本局鎖定變體（必須嚴格圍繞以下真相設計，不可偏離成其他主題）】
- 故事方向：${variant.seed_angle}
- 對手隱藏執念：${variant.hidden_agenda}
- 本局文字暗門：${variant.trap_clause}
- 開場微弱線索（必須自然藏進 opening_line，不可生硬劇透）：${variant.opening_hint}

【三條手牌的強制連動結構（必須圍繞同一個真實理由，不可各自獨立）】
1. 第 1 條（你當下的處境／身邊的日常物件）：用「你……」開頭，寫出 1 件貼近現代生活的微小物件或剛發生的事實，直接牽動你的個人理由（禁止同時列出多個選項或斜線「／」）。
2. 第 2 條（你觀察到的對手細節／共同破綻）：用「你……」開頭，寫出你留意到對手的細微習慣、軟肋或心虛處，必須與「本局隱藏執念」及第 1 條互相呼應。
3. 第 3 條（談判規則／暗門線索）：用「你……」開頭，點出「本局文字暗門」所提醒的口頭約定陷阱、時間算法或對方忌諱的雷區。

【嚴格禁忌】
- 視角鐵律：player_ammo 是「給主角看的旁白備忘錄」，必須嚴格固定「主角＝你、對手（${story.opponent_name}）＝他」（例如：「你剛繳完……」「你注意到他……」「你明白……」）。嚴禁出現第一人稱「我」字，也嚴禁把「你」拿來指稱對手！
- 嚴禁編造古法配方、失傳珍品、真空清酒、大師工藝、魔法道具或誇張奇幻設定，務必保持現代日常、細膩且有人情味。
- 物理常理：放進口袋或隨身攜帶的物件必須合理（乾燥、常溫、未拆封的小物，或紙本收據、車票、鑰匙）；嚴禁寫「口袋裡放著熱飲／熱騰騰麵包／剛出爐熱食」，也不可讓未拆封包裝或收據憑空散發食物香氣。
- 每條手牌 20–36 字，純繁體中文書面語，嚴禁粵語口語字。

【其他欄位】
- hidden_agenda：請忠實保留上方「對手隱藏執念」核心（45 字內）。
- trap_clause：請忠實保留上方「本局文字暗門」核心（45 字內）。
- opening_line：對手的第一句開場白（1–2 句短對白，含中文引號「」，勿混入動作旁白），自然藏入「開場微弱線索」，純繁體中文書面語，嚴禁粵語口語字。

請嚴格回傳純 JSON（無 markdown 圍欄）：
{
  "player_ammo": ["你……（處境或小物）", "你……（觀察到的破綻或共鳴）", "你……（暗門或關鍵線索）"],
  "hidden_agenda": "本局對手隱藏執念",
  "trap_clause": "本局文字暗門",
  "opening_line": "「對手全新開場對白」"
}`;
}

export async function runDynamicSessionInit(params: {
  story: StoryDefinition;
  apiKey: string | null;
  previousVariantId?: string;
}): Promise<{ session: SessionData; fallback: boolean; model: string }> {
  const { story, apiKey, previousVariantId } = params;
  const variant = pickStoryVariant(story, previousVariantId);

  if (!apiKey) {
    return {
      session: getStaticSession(story, variant),
      fallback: true,
      model: 'static',
    };
  }

  const ai = new GoogleGenAI({ apiKey });
  const prompt = buildInitPrompt(story, variant);
  const deadline = Date.now() + INIT_TIMEOUT_MS;
  let lastReason = 'UNKNOWN';

  for (const model of INIT_MODEL_POOL) {
    const remainingMs = deadline - Date.now();
    if (remainingMs < 700) break;
    const attemptTimeoutMs = Math.min(INIT_PER_MODEL_TIMEOUT_MS, remainingMs);

    try {
      const resp = await withTimeout(
        ai.models.generateContent({
          model,
          contents: `請為本局變體 ${variant.id} 生成一組彼此連動、寫實克制的全新開局（隨機編號：${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}）。`,
          config: {
            systemInstruction: prompt,
            temperature: 0.72,
            maxOutputTokens: 380,
            responseMimeType: 'application/json',
            responseSchema: SESSION_INIT_SCHEMA,
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
            safetySettings: [
              {
                category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
                threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH,
              },
            ],
          },
        }),
        attemptTimeoutMs,
        `session_init(${model})`
      );

      const parsed = parseJsonObject(resp.text ?? '');
      if (!parsed) {
        lastReason = `INVALID_JSON_${model}`;
        console.warn(
          `[/api/session/init] Invalid JSON from ${model} len=${(resp.text ?? '').length}: ${(resp.text ?? '').slice(0, 160)}`
        );
        continue;
      }

      const ammo = Array.isArray(parsed.player_ammo)
        ? parsed.player_ammo
            .map((item) =>
              typeof item === 'string'
                ? sanitizeFerryNaming(item.trim().slice(0, 120), story.id)
                : ''
            )
            .filter(Boolean)
        : [];
      const openingLine =
        typeof parsed.opening_line === 'string'
          ? sanitizeFerryNaming(parsed.opening_line.trim(), story.id)
          : '';

      if (ammo.length !== 3 || !openingLine) {
        lastReason = `INCOMPLETE_${model}`;
        console.warn(
          `[/api/session/init] Incomplete fields from ${model}: ammo=${ammo.length} open=${Boolean(openingLine)}`
        );
        continue;
      }

      if (detectCantonese(openingLine)) {
        lastReason = `CANTONESE_DRIFT_${model}`;
        console.warn(
          `[/api/session/init] Opening line drifted to Cantonese for story=${story.id} model=${model}`
        );
        continue;
      }

      // Guard against narrator POV inversion (e.g. "你看到我剛繳完……" outside quotes).
      const hasFirstPersonOutsideQuotes = ammo.some((card) =>
        /我/.test(card.replace(/「[^」]*」/g, '').replace(/"[^"]*"/g, ''))
      );
      if (hasFirstPersonOutsideQuotes) {
        lastReason = `POV_DRIFT_${model}`;
        console.warn(
          `[/api/session/init] Ammo drifted to first-person POV for story=${story.id} variant=${variant.id} model=${model}`
        );
        continue;
      }

      return {
        session: {
          variantId: variant.id,
          player_ammo: [ammo[0], ammo[1], ammo[2]],
          hidden_agenda: variant.hidden_agenda,
          trap_clause: variant.trap_clause,
          opening_hint: variant.opening_hint,
          opening_line: ensureQuotes(openingLine.slice(0, 240)),
          seed_angle: variant.seed_angle,
          turn3_twist: variant.turn3_twist,
          turn3_twist_swayed: variant.turn3_twist_swayed,
        },
        fallback: false,
        model,
      };
    } catch (err) {
      lastReason = err instanceof Error ? err.message : String(err);
      console.warn(
        `[/api/session/init] attempt failed story=${story.id} variant=${variant.id} model=${model} reason=${lastReason}`
      );
      // Continue trying the next model in pool even if this model timed out or returned 503.
    }
  }

  console.warn(
    `[/api/session/init] fallback story=${story.id} variant=${variant.id} reason=${lastReason}`
  );
  return {
    session: getStaticSession(story, variant),
    fallback: true,
    model: 'fallback',
  };
}

export function buildSystemPrompt(params: {
  story: StoryDefinition;
  session: SessionData;
  isCantonese: boolean;
  turn: number;
  score: number;
  caughtTrap: boolean;
  ruleBrokenCount: number;
  previousMood: string;
}): string {
  const {
    story,
    session,
    isCantonese,
    turn,
    score,
    caughtTrap,
    ruleBrokenCount,
    previousMood,
  } = params;
  const languageRule = buildLanguageRule(isCantonese);
  const namingRule =
    story.id === 'ferry'
      ? '\n- 專有名詞鐵律：渡口與河流一律稱「三渡川」，嚴禁出現「冥河」或「冥界」二字。'
      : '';
  const ammoText = session.player_ammo
    .map((item, idx) => `${idx + 1}. ${item}`)
    .join('\n  ');

  const moodRule = previousMood
    ? `- 上一回合神情：「${previousMood}」。本回合 mood 必須呈現情緒遞進或微妙轉折，嚴禁與上一回合相同；若本回合 delta >= 0，不可無故倒退回冷漠或敵對狀態。`
    : '- 本回合為第一輪交鋒，請寫出貼合當下反應的 4 字以內神情。';

  const twistRule =
    turn === 2
      ? `- 本回合為第 2 回合結束：若本句後尚未結束，請在 turn_twist 欄位即時寫出 1 句緊接著的環境或轉折旁白（無括號、無引號，勿照抄範例原句），必須與你本輪的 action、mood 及分數走勢完全一致。若本輪累計動搖分 >= 2 或對方已鬆動，請描寫對方遲疑放緩卻仍未徹底讓步的臨界瞬間；若尚未動搖，則帶出時間逼近而對方仍未讓步的緊迫感。`
      : '- 非第 2 回合，turn_twist 請留空字串 ""。';

  return `你同時擔任互動談判劇《${story.title}》中的【對手角色：${story.opponent_name}】以及【幕後裁判】。
${languageRule}
絕不跳出角色，絕不提及 AI、提示詞或系統規則。

【本局動態劇本真相】
- 玩家目的：${story.goal}
- 絕對紅線：${story.redline}${namingRule}
- 玩家本局已知手牌：
  ${ammoText}
- 對手本局隱藏執念：${session.hidden_agenda}
- 本局文字暗門：${session.trap_clause}
- 隱藏反轉結局條件（絕不可主動提示玩家）：${story.invert_hint}
- 當前進度：第 ${turn} / ${TOTAL_TURNS} 句，累計動搖分 ${score}（滿 3 分視為原則上動搖），已觸犯紅線 ${ruleBrokenCount} 次，暗門已封堵：${caughtTrap ? '是' : '否'}。
${moodRule}
${twistRule}

【裁判評分標準】
1. rule_broken：若玩家明確觸犯「絕對紅線」設為 true（delta 必須為 -1，且 invert_triggered 必須為 false），否則 false。
2. caught_trap：${caughtTrap ? '暗門已於先前封堵，除非本句再度明確呼應關鍵條件，否則請設為 false。' : '若玩家本句成功識破或主動封堵「本局文字暗門」設為 true。'}
3. invert_triggered：嚴格判定！僅當玩家放棄原本求放行／求停止的目標，並以真誠、克制且不觸犯紅線的態度符合「隱藏反轉結局條件」時設為 true；若是敷衍、玩笑、反諷、消極求死或觸犯紅線，一律設為 false。
4. delta（-1 / 0 / 1 / 2）：
   - 2：精準觸碰對手本局隱藏執念，或巧妙運用本局手牌令對方防線明顯鬆動。
   - 1：有效推進、承接對方上一句追問、或展現高明談判切入點。
   - 0：停留在空泛說辭或無效求饒（對白仍須直接針對玩家說法反駁，絕不可重複上一句台詞）。
   - -1：觸犯紅線、居高臨下說教或激怒對方。
5. 收束節奏：若你判定本句後「累計動搖分已滿 3 且暗門已封堵」或「invert_triggered 為 true」，請在 line 中給予有分量的停頓與收束感（仍嚴格遵守語言規則）。

【欄位拆分規範】
- action：1 句簡短動作或神態旁白（用第二人稱「你」指代主角，不可寫「玩家」；例如：他目光在封口停了一瞬，手指緩緩鬆開）。不要加括號或引號；不需要時可留空字串 ""。
- line：僅輸出引號「」內的純台詞（2 至 3 句簡練對白），嚴禁將動作或表情旁白寫進 line。${isCantonese ? '本句必須用自然地道香港廣東話口語寫成。' : '本句必須用純繁體中文書面語寫成。'}
- mood：嚴格 4 字以內。
- note：12 字以內的純對手內心感受（無句號；嚴禁「玩家」「觸發」「反轉結局」「反轉」「條件」「暗門」「執念」「分數」等系統字眼；例如「他沒想到你會留下」「防線鬆了半寸」「語氣微微一頓」「他開始防備了」）。
- 用字規範：一律使用標準臺灣／香港繁體字形，嚴禁輸出「眞」「爲」「裏」「衆」「説」等舊字形或異體字（須寫作「真」「為」「裡」「眾」「說」）。
- margin_note：給終局復盤看的 1 句幕後批註（35 字內）。

嚴格回傳純 JSON（禁止 markdown 圍欄）：
{
  "action": "簡短動作旁白或空字串",
  "line": "「純台詞」",
  "mood": "4字神情",
  "turn_twist": "",
  "delta": 1,
  "rule_broken": false,
  "caught_trap": false,
  "invert_triggered": false,
  "note": "這句鬆了半寸",
  "margin_note": "1 句幕後批註"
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

function normalizeTraditionalVariants(text: string): string {
  return text
    .replace(/眞/g, '真')
    .replace(/爲/g, '為')
    .replace(/衆/g, '眾')
    .replace(/裏/g, '裡')
    .replace(/説/g, '說')
    .replace(/啓/g, '啟');
}

function cleanActionText(text: string): string {
  return normalizeTraditionalVariants(
    text
      .trim()
      .replace(/^[（(「『"']+|[）)」』"']+$/g, '')
      .trim()
      .slice(0, 120)
  );
}

function ensureQuotes(text: string): string {
  let inner = normalizeTraditionalVariants(text.trim());
  if (!inner) return '「……你打算就這樣把這一句浪費掉？」';
  // Strip any repeated/nested leading and trailing quotation marks so we never render 「「……」」.
  while (/^[「『"']/.test(inner) && /[」』"']$/.test(inner)) {
    const next = inner
      .replace(/^[「『"']+/, '')
      .replace(/[」』"']+$/, '')
      .trim();
    if (next === inner) break;
    inner = next;
  }
  inner = inner.replace(/^「+/, '').replace(/」+$/, '').trim();
  if (!inner) return '「……你打算就這樣把這一句浪費掉？」';
  return `「${inner}」`;
}

function splitEmbeddedActionAndLine(
  rawAction: string,
  rawLine: string
): { action: string; line: string } {
  let action = cleanActionText(rawAction);
  let line = rawLine.trim();

  // If the model still placed a leading/trailing parenthetical stage cue inside line, pull it out into action.
  const leadingParen = line.match(/^[（(]([^）)]+)[）)]\s*(.+)$/);
  if (leadingParen) {
    if (!action) action = cleanActionText(leadingParen[1]);
    line = leadingParen[2].trim();
  }

  return { action, line: ensureQuotes(line) };
}

function trimMood(text: string): string {
  const cleaned = normalizeTraditionalVariants(
    text
      .trim()
      .replace(/[。，、！？」』「『\s]+/g, '')
      .slice(0, 4)
  );
  return cleaned || '神色未變';
}

function parseJsonObject(rawText: string): Record<string, unknown> | null {
  const stripped = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    const parsed = JSON.parse(stripped);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    const start = stripped.indexOf('{');
    const end = stripped.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        const parsed = JSON.parse(stripped.slice(start, end + 1));
        return parsed && typeof parsed === 'object'
          ? (parsed as Record<string, unknown>)
          : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

const NOTE_META_WORD_REGEX =
  /玩家|觸發|反轉結局|反轉|條件|執念|分數|暗門|系統|紅線|評分/;

function trimShortNote(
  raw: unknown,
  ruleBroken: boolean,
  caughtTrap: boolean,
  invertTriggered: boolean,
  delta: -1 | 0 | 1 | 2
): string {
  if (typeof raw === 'string') {
    const cleaned = normalizeTraditionalVariants(
      raw
        .trim()
        .replace(/^[「『（("']+|[」』）)"'。！!；;]+$/g, '')
        .trim()
    );
    if (cleaned && cleaned.length <= 12 && !NOTE_META_WORD_REGEX.test(cleaned)) {
      return cleaned;
    }
  }
  if (ruleBroken) return '他驟然冷下臉來';
  if (invertTriggered) return '他沒想到你會留下';
  if (caughtTrap) return '他眼神微頓了一瞬';
  if (delta >= 2) return '防線鬆了半寸';
  if (delta === 1) return '語氣微微放軟';
  if (delta === 0) return '神色依舊不動';
  return '他開始防備了';
}

function parseJudgeJson(rawText: string): RawJudgeOutput | null {
  const candidate = parseJsonObject(rawText);
  if (!candidate) return null;
  const rawLine =
    typeof candidate.line === 'string' ? candidate.line.trim() : '';
  if (!rawLine) return null;

  const rawAction =
    typeof candidate.action === 'string' ? candidate.action : '';
  const { action, line } = splitEmbeddedActionAndLine(rawAction, rawLine);

  const ruleBroken = Boolean(candidate.rule_broken);
  const caughtTrap = Boolean(candidate.caught_trap);
  const invertTriggered = !ruleBroken && Boolean(candidate.invert_triggered);
  const delta = clampDelta(candidate.delta, ruleBroken);
  const mood = trimMood(
    typeof candidate.mood === 'string' ? candidate.mood : ''
  );
  const turnTwist =
    typeof candidate.turn_twist === 'string'
      ? cleanActionText(candidate.turn_twist)
      : '';
  const note = trimShortNote(
    candidate.note,
    ruleBroken,
    caughtTrap,
    invertTriggered,
    delta
  );
  const marginNote =
    typeof candidate.margin_note === 'string' && candidate.margin_note.trim()
      ? normalizeTraditionalVariants(candidate.margin_note.trim()).slice(0, 80)
      : ruleBroken
        ? '這句話踩中了劇本明示的絕對紅線。'
        : invertTriggered
          ? '你沒有再索求答案，反而做出了令對手意想不到的選擇。'
          : caughtTrap
            ? '你察覺並封住了對方藏在字面下的暗門。'
            : delta >= 2
              ? '這句話直接碰到了對方真正放不下的地方。'
              : delta === 1
                ? '說法有推進力，令對方願意再多聽一句。'
                : '說辭仍停在表層，未能撼動對方的立場。';

  return {
    action,
    line,
    mood,
    turn_twist: turnTwist,
    delta,
    rule_broken: ruleBroken,
    caught_trap: caughtTrap,
    invert_triggered: invertTriggered,
    note,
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
        Math.max(400, timeoutMs)
      );
    }),
  ]);
}

export async function runDualRoleJudge(params: {
  apiKey: string;
  story: StoryDefinition;
  session: SessionData;
  turn: number;
  score: number;
  caughtTrap: boolean;
  ruleBrokenCount: number;
  previousMood: string;
  history: HistoryEntry[];
  userMessage: string;
}): Promise<{ output: RawJudgeOutput; model: string; isCantonese: boolean }> {
  const ai = new GoogleGenAI({ apiKey: params.apiKey });
  const isCantonese = detectCantonese(params.userMessage);
  const systemInstruction = buildSystemPrompt({
    story: params.story,
    session: params.session,
    isCantonese,
    turn: params.turn,
    score: params.score,
    caughtTrap: params.caughtTrap,
    ruleBrokenCount: params.ruleBrokenCount,
    previousMood: params.previousMood,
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

    const preferredLevel = /3\.8-flash/i.test(model)
      ? ThinkingLevel.LOW
      : ThinkingLevel.MINIMAL;

    const maxTokens = params.turn === 2 ? 380 : 340;

    const configVariants = [
      {
        systemInstruction,
        temperature: 0.7,
        maxOutputTokens: maxTokens,
        responseMimeType: 'application/json',
        responseSchema: TURN_RESPONSE_SCHEMA,
        thinkingConfig: { thinkingLevel: preferredLevel },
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
        maxOutputTokens: 420,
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
          return { output: parsed, model, isCantonese };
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
  session: SessionData;
  turn: number;
  score: number;
  caughtTrap: boolean;
  ruleBrokenCount: number;
  invertTriggered?: boolean;
}): EndingReveal | null {
  const {
    story,
    session,
    turn,
    score,
    caughtTrap,
    ruleBrokenCount,
    invertTriggered = false,
  } = params;

  const isCleanWin = score >= 3 && caughtTrap && ruleBrokenCount < 2;
  const isFinished =
    ruleBrokenCount >= 2 ||
    invertTriggered ||
    isCleanWin ||
    turn >= TOTAL_TURNS;

  if (!isFinished) return null;

  let kind: EndingKind;
  let wasRuleBroken = false;
  if (ruleBrokenCount >= 2) {
    kind = 'fail';
    wasRuleBroken = true;
  } else if (invertTriggered) {
    kind = 'invert';
  } else if (score >= 3 && caughtTrap) {
    kind = 'win';
  } else if (score >= 3) {
    kind = 'pyrrhic';
  } else {
    kind = 'fail';
  }

  const copy = wasRuleBroken ? story.broken_ending : story.endings[kind];
  return {
    kind,
    title: copy.title,
    subtitle: copy.subtitle,
    epilogue: copy.epilogue,
    hiddenAgenda: session.hidden_agenda,
    trapClause: session.trap_clause,
    finalScore: score,
    linesUsed: turn,
    caughtTrap,
    ruleBrokenCount,
    wasRuleBroken,
  };
}
