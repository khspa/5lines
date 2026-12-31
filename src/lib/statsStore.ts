import { isStoryId } from './stories';
import type { EndingKind, StoryId, StoryPublicStats } from './types';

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

export async function readAllPublicStats(): Promise<
  Partial<Record<StoryId, StoryPublicStats>>
> {
  const projectId = await resolveProjectId();
  const token = await resolveAccessToken();
  if (!projectId || !token) return {};

  const db = encodeURIComponent(getDatabaseId());
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${db}/documents/${COLLECTION}?pageSize=50`;

  try {
    const res = await fetchWithTimeout(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });

    if (res.status === 404) return {};
    if (!res.ok) {
      console.warn(`[/api/stats] Firestore read HTTP ${res.status}`);
      return {};
    }

    const body = (await res.json()) as {
      documents?: Array<{
        name?: string;
        fields?: Record<string, { integerValue?: string; doubleValue?: number }>;
      }>;
    };

    const result: Partial<Record<StoryId, StoryPublicStats>> = {};
    for (const doc of body.documents ?? []) {
      const docId = doc.name?.split('/').pop();
      if (!isStoryId(docId)) continue;
      const plays = parseFirestoreInt(doc.fields, 'plays');
      if (plays < 1) continue;
      const wins = parseFirestoreInt(doc.fields, 'wins');
      const pyrrhic = parseFirestoreInt(doc.fields, 'pyrrhic');
      const totalWinLines = parseFirestoreInt(doc.fields, 'totalWinLines');
      const successes = wins + pyrrhic;
      const winRate = Math.min(100, Math.round((successes / plays) * 100));
      const avgLines =
        successes > 0 ? Math.round((totalWinLines / successes) * 10) / 10 : null;

      result[docId] = { plays, winRate, avgLines };
    }

    return result;
  } catch (err) {
    console.warn(
      `[/api/stats] Firestore read skipped: ${err instanceof Error ? err.message : String(err)}`
    );
    return {};
  }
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
