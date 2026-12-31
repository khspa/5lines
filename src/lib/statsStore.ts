import { isStoryId, STORIES } from './stories';
import type {
  EndingKind,
  StoryCategory,
  StoryId,
  StoryPublicStats,
} from './types';

export interface AdminStatsRow {
  storyId: StoryId;
  title: string;
  category: StoryCategory;
  plays: number;
  wins: number;
  pyrrhic: number;
  inverts: number;
  fails: number;
  winRate: number | null;
  avgLines: number | null;
}

export interface AdminStatsPayload {
  configured: boolean;
  totals: {
    plays: number;
    successes: number;
    inverts: number;
    winRate: number | null;
    avgLines: number | null;
  };
  rows: AdminStatsRow[];
}

const COLLECTION = 'sway_stats';
const METADATA_BASE = 'http://metadata.google.internal/computeMetadata/v1';
const REQUEST_TIMEOUT_MS = 3_000;

interface TokenCache {
  token: string;
  expiresAt: number;
}

let cachedToken: TokenCache | null = null;
let cachedProjectId: string | null = null;

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = REQUEST_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function resolveProjectId(): Promise<string | null> {
  const envProject =
    process.env.GOOGLE_CLOUD_PROJECT?.trim() ||
    process.env.GCP_PROJECT?.trim() ||
    process.env.GCLOUD_PROJECT?.trim();
  if (envProject) return envProject;
  if (cachedProjectId) return cachedProjectId;
  if (!process.env.K_SERVICE) return null;

  try {
    const res = await fetchWithTimeout(
      `${METADATA_BASE}/project/project-id`,
      { headers: { 'Metadata-Flavor': 'Google' } },
      1_500
    );
    if (!res.ok) return null;
    const text = (await res.text()).trim();
    if (text) {
      cachedProjectId = text;
      return text;
    }
  } catch {
    return null;
  }
  return null;
}

async function resolveAccessToken(): Promise<string | null> {
  const now = Date.now();
  if (cachedToken && cachedToken.expiresAt > now + 60_000) {
    return cachedToken.token;
  }

  // Only query GCE/Cloud Run metadata server when running on Cloud Run or explicitly enabled.
  if (!process.env.K_SERVICE && !process.env.USE_METADATA_AUTH) {
    return null;
  }

  try {
    const res = await fetchWithTimeout(
      `${METADATA_BASE}/instance/service-accounts/default/token`,
      { headers: { 'Metadata-Flavor': 'Google' } },
      1_500
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      access_token?: string;
      expires_in?: number;
    };
    if (!data.access_token) return null;
    const expiresInMs = Math.max(60, Number(data.expires_in) || 300) * 1000;
    cachedToken = {
      token: data.access_token,
      expiresAt: now + expiresInMs,
    };
    return data.access_token;
  } catch {
    return null;
  }
}

function getDatabaseId(): string {
  return process.env.FIRESTORE_DATABASE_ID?.trim() || '(default)';
}

function parseFirestoreInt(
  fields: Record<string, { integerValue?: string; doubleValue?: number }> | undefined,
  key: string
): number {
  const entry = fields?.[key];
  if (!entry) return 0;
  if (entry.integerValue !== undefined) {
    const parsed = Number.parseInt(entry.integerValue, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  }
  if (typeof entry.doubleValue === 'number' && Number.isFinite(entry.doubleValue)) {
    return Math.max(0, Math.round(entry.doubleValue));
  }
  return 0;
}

type RawStatsDocMap = Partial<
  Record<
    StoryId,
    {
      plays: number;
      wins: number;
      pyrrhic: number;
      inverts: number;
      fails: number;
      totalWinLines: number;
    }
  >
>;

async function readRawStatsDocuments(): Promise<{
  configured: boolean;
  docs: RawStatsDocMap;
}> {
  const projectId = await resolveProjectId();
  const token = await resolveAccessToken();
  if (!projectId || !token) return { configured: false, docs: {} };

  const db = encodeURIComponent(getDatabaseId());
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${db}/documents/${COLLECTION}?pageSize=50`;

  try {
    const res = await fetchWithTimeout(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });

    if (res.status === 404) return { configured: true, docs: {} };
    if (!res.ok) {
      console.warn(`[/api/stats] Firestore read HTTP ${res.status}`);
      return { configured: false, docs: {} };
    }

    const body = (await res.json()) as {
      documents?: Array<{
        name?: string;
        fields?: Record<string, { integerValue?: string; doubleValue?: number }>;
      }>;
    };

    const docs: RawStatsDocMap = {};
    for (const doc of body.documents ?? []) {
      const docId = doc.name?.split('/').pop();
      if (!isStoryId(docId)) continue;
      docs[docId] = {
        plays: parseFirestoreInt(doc.fields, 'plays'),
        wins: parseFirestoreInt(doc.fields, 'wins'),
        pyrrhic: parseFirestoreInt(doc.fields, 'pyrrhic'),
        inverts: parseFirestoreInt(doc.fields, 'inverts'),
        fails: parseFirestoreInt(doc.fields, 'fails'),
        totalWinLines: parseFirestoreInt(doc.fields, 'totalWinLines'),
      };
    }

    return { configured: true, docs };
  } catch (err) {
    console.warn(
      `[/api/stats] Firestore read skipped: ${err instanceof Error ? err.message : String(err)}`
    );
    return { configured: false, docs: {} };
  }
}

export async function readAllPublicStats(): Promise<
  Partial<Record<StoryId, StoryPublicStats>>
> {
  const { docs } = await readRawStatsDocuments();
  const result: Partial<Record<StoryId, StoryPublicStats>> = {};

  for (const [id, entry] of Object.entries(docs) as Array<
    [StoryId, NonNullable<RawStatsDocMap[StoryId]>]
  >) {
    if (entry.plays < 1) continue;
    const successes = entry.wins + entry.pyrrhic;
    const winRate = Math.min(100, Math.round((successes / entry.plays) * 100));
    const avgLines =
      successes > 0
        ? Math.round((entry.totalWinLines / successes) * 10) / 10
        : null;
    result[id] = { plays: entry.plays, winRate, avgLines };
  }

  return result;
}

export async function readAllAdminStats(): Promise<AdminStatsPayload> {
  const { configured, docs } = await readRawStatsDocuments();
  let totalPlays = 0;
  let totalWins = 0;
  let totalPyrrhic = 0;
  let totalInverts = 0;
  let totalWinLines = 0;

  const rows: AdminStatsRow[] = STORIES.map((story) => {
    const entry = docs[story.id];
    const plays = entry?.plays ?? 0;
    const wins = entry?.wins ?? 0;
    const pyrrhic = entry?.pyrrhic ?? 0;
    const inverts = entry?.inverts ?? 0;
    const fails = entry?.fails ?? 0;
    const winLines = entry?.totalWinLines ?? 0;
    const successes = wins + pyrrhic;

    totalPlays += plays;
    totalWins += wins;
    totalPyrrhic += pyrrhic;
    totalInverts += inverts;
    totalWinLines += winLines;

    return {
      storyId: story.id,
      title: story.title,
      category: story.category,
      plays,
      wins,
      pyrrhic,
      inverts,
      fails,
      winRate:
        plays > 0 ? Math.min(100, Math.round((successes / plays) * 100)) : null,
      avgLines:
        successes > 0 ? Math.round((winLines / successes) * 10) / 10 : null,
    };
  });

  const totalSuccesses = totalWins + totalPyrrhic;
  return {
    configured,
    totals: {
      plays: totalPlays,
      successes: totalSuccesses,
      inverts: totalInverts,
      winRate:
        totalPlays > 0
          ? Math.min(100, Math.round((totalSuccesses / totalPlays) * 100))
          : null,
      avgLines:
        totalSuccesses > 0
          ? Math.round((totalWinLines / totalSuccesses) * 10) / 10
          : null,
    },
    rows,
  };
}

export async function recordStoryOutcome(params: {
  storyId: StoryId;
  outcome: EndingKind;
  linesUsed: number;
}): Promise<{ ok: boolean; skipped?: boolean }> {
  const projectId = await resolveProjectId();
  const token = await resolveAccessToken();
  if (!projectId || !token) return { ok: false, skipped: true };

  const databaseId = getDatabaseId();
  const docName = `projects/${projectId}/databases/${databaseId}/documents/${COLLECTION}/${params.storyId}`;
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents:commit`;

  const fieldTransforms: Array<{
    fieldPath: string;
    increment: { integerValue: string };
  }> = [{ fieldPath: 'plays', increment: { integerValue: '1' } }];

  if (params.outcome === 'win') {
    fieldTransforms.push({ fieldPath: 'wins', increment: { integerValue: '1' } });
    fieldTransforms.push({
      fieldPath: 'totalWinLines',
      increment: { integerValue: String(params.linesUsed) },
    });
  } else if (params.outcome === 'pyrrhic') {
    fieldTransforms.push({
      fieldPath: 'pyrrhic',
      increment: { integerValue: '1' },
    });
    fieldTransforms.push({
      fieldPath: 'totalWinLines',
      increment: { integerValue: String(params.linesUsed) },
    });
  } else if (params.outcome === 'invert') {
    fieldTransforms.push({
      fieldPath: 'inverts',
      increment: { integerValue: '1' },
    });
  } else {
    fieldTransforms.push({
      fieldPath: 'fails',
      increment: { integerValue: '1' },
    });
  }

  try {
    const res = await fetchWithTimeout(commitUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        writes: [
          {
            transform: {
              document: docName,
              fieldTransforms,
            },
          },
        ],
      }),
    });

    if (!res.ok) {
      console.warn(`[/api/stats/record] Firestore commit HTTP ${res.status}`);
      return { ok: false, skipped: true };
    }
    return { ok: true };
  } catch (err) {
    console.warn(
      `[/api/stats/record] Firestore commit skipped: ${err instanceof Error ? err.message : String(err)}`
    );
    return { ok: false, skipped: true };
  }
}
