/**
 * Natural-language edit assistant (issue #68).
 *
 * Sends a text description + the current EditParams to Claude Haiku and
 * gets back a JSON diff of slider values to apply. The user supplies their
 * own Anthropic API key, stored in localStorage. No data leaves the device
 * beyond what the user's own key authorises.
 *
 * See ADR-006 (docs/adr/006-nl-edit-assistant.md) for the decision rationale.
 */
import { EDIT_RANGES } from '@/edits/ranges';
import type { EditParams } from '@/edits/types';

const STORAGE_KEY = 'pe_anthropic_api_key';
const MODEL = 'claude-haiku-4-5-20251001';
const API_URL = 'https://api.anthropic.com/v1/messages';

/** Retrieves the API key from localStorage, or null if not set. */
export function getApiKey(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Persists the API key in localStorage. Pass null to clear it. */
export function setApiKey(key: string | null): void {
  try {
    if (key) localStorage.setItem(STORAGE_KEY, key);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors (private browsing, quota).
  }
}

export class NlEditError extends Error {
  constructor(
    public readonly code: 'no-api-key' | 'api-error' | 'parse-error',
    message: string,
  ) {
    super(message);
    this.name = 'NlEditError';
  }
}

const SYSTEM_PROMPT = `You are a photo-editing assistant. The user describes a look or adjustment in plain language. Reply with ONLY a JSON object (no prose, no code block) mapping EditParams keys to their desired numeric values. Use only the keys listed below and stay within each range. Do not include keys the user did not ask to change.

Available keys and ranges (inclusive):
${Object.entries(EDIT_RANGES)
  .map(([k, r]) => `  "${k}": ${r.min} to ${r.max} (default ${r.default})`)
  .join('\n')}`;

/**
 * Translates a plain-text description into an EditParams diff.
 *
 * @throws {NlEditError} If no API key is set, the request fails, or the
 *   response cannot be parsed as a valid JSON object.
 */
export async function describeEdit(
  description: string,
  current: EditParams,
): Promise<Partial<EditParams>> {
  const key = getApiKey();
  if (!key) throw new NlEditError('no-api-key', 'No Anthropic API key set.');

  const userMessage = `Current edit values: ${JSON.stringify(current, null, 0)}\n\nRequested change: ${description}`;

  let responseText: string;
  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 512,
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: userMessage }],
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      throw new NlEditError('api-error', `API error ${res.status}: ${body.slice(0, 200)}`);
    }

    const json = (await res.json()) as { content?: Array<{ type: string; text: string }> };
    responseText = json.content?.find((b) => b.type === 'text')?.text ?? '';
  } catch (err) {
    if (err instanceof NlEditError) throw err;
    throw new NlEditError('api-error', err instanceof Error ? err.message : 'Network error');
  }

  // Strip any accidental markdown code fences.
  const cleaned = responseText
    .replace(/^```[a-z]*\n?/m, '')
    .replace(/\n?```$/m, '')
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new NlEditError('parse-error', `Could not parse response: ${cleaned.slice(0, 100)}`);
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new NlEditError('parse-error', 'Response was not a JSON object.');
  }

  // Validate and clamp values against EDIT_RANGES; drop unknown keys.
  const diff: Partial<EditParams> = {};
  for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
    const rangeKey = k as keyof EditParams;
    const range = EDIT_RANGES[rangeKey];
    if (range === undefined) continue;
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    (diff as Record<keyof EditParams, number>)[rangeKey] = Math.min(
      range.max,
      Math.max(range.min, v),
    );
  }

  return diff;
}
