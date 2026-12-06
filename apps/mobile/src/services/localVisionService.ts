import { File } from "expo-file-system";

import type {
  CaptureMode,
  ExtractedItemPreview,
  ExtractPreviewResponse,
  ItemType,
  ProviderFailureDetail,
  RepeatFrequency,
} from "../types/api";
import { formatLocalIsoWithOffset, getDeviceTimezone } from "../utils/dateUtils";
import { getVisionKeys } from "./secureStorage";

export class LocalVisionError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly providerErrors: ProviderFailureDetail[];
  readonly retryAt: string | null;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    providerErrors: ProviderFailureDetail[] = [],
    retryAt: string | null = null,
  ) {
    super(message);
    this.name = "LocalVisionError";
    this.statusCode = statusCode;
    this.code = code;
    this.providerErrors = providerErrors;
    this.retryAt = retryAt;
  }
}

class RetryableProviderError extends Error {
  readonly provider: string;
  readonly statusCode: number | null;
  readonly retryAt: string | null;

  constructor(
    provider: string,
    statusCode: number | null,
    reason: string,
    retryAt: string | null = null,
  ) {
    super(reason);
    this.provider = provider;
    this.statusCode = statusCode;
    this.retryAt = retryAt;
  }
}

const GEMINI_MODELS = [
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.0-flash",
  "gemini-3.5-flash-lite",
  "gemini-3.6-flash",
  "gemini-3.8-flash",
];
const OPENAI_PREFERRED_MODELS = ["gpt-4o-mini", "gpt-4.1-mini", "gpt-4o", "gpt-4.1"];
const OPENAI_MODEL = "gpt-4o-mini";
const OPENROUTER_MODEL = "anthropic/claude-3.5-sonnet";
const REQUEST_TIMEOUT_MS = 18000;

let preferredGeminiModel: string | null = null;
let preferredOpenAIModel: string | null = null;

export interface VisionKeyTestResult {
  provider: "gemini" | "openai" | "openrouter";
  label: string;
  ok: boolean;
  detectedModel: string | null;
  availableCount: number;
  message: string;
}

const SYSTEM_PROMPT = [
  'Extract every distinct item from the image as JSON: {"items":[...]}. Never merge multiple checklist items or events into one note.',
  "Types: 'event' (title, is_all_day, event_start ISO-8601+offset, optional event_end/venue/notes), 'kill_switch' (trial/renewal: title, charge_date ISO-8601+offset, is_all_day, optional cancel_url), 'task' (checklists/to-dos/habits: title, event_start=due or today ISO-8601+offset, optional event_end/notes, is_all_day=true if no time).",
  "Recurrence: infer repeat_frequency ('none'|'daily'|'weekly'|'monthly'|'yearly'), repeat_interval>=1, repeat_until from phrases like 'daily', '1/day', 'each day', 'every 2 weeks', 'monthly'.",
  "Resolve relative dates using the caller's local datetime and timezone.",
].join("\n");

const ITEM_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    item_type: { type: "string", enum: ["event", "kill_switch", "task"] },
    title: { type: "string" },
    is_all_day: { type: "boolean" },
    event_start: { type: ["string", "null"] },
    event_end: { type: ["string", "null"] },
    venue: { type: ["string", "null"] },
    notes: { type: ["string", "null"] },
    charge_date: { type: ["string", "null"] },
    cancel_url: { type: ["string", "null"] },
    repeat_frequency: {
      type: "string",
      enum: ["none", "daily", "weekly", "monthly", "yearly"],
    },
    repeat_interval: { type: "integer", minimum: 1 },
    repeat_until: { type: ["string", "null"] },
  },
  required: [
    "item_type",
    "title",
    "is_all_day",
    "event_start",
    "event_end",
    "venue",
    "notes",
    "charge_date",
    "cancel_url",
    "repeat_frequency",
    "repeat_interval",
    "repeat_until",
  ],
};

const GEMINI_BATCH_SCHEMA = {
  type: "OBJECT",
  properties: {
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          item_type: { type: "STRING", enum: ["event", "kill_switch", "task"] },
          title: { type: "STRING" },
          is_all_day: { type: "BOOLEAN" },
          event_start: { type: "STRING", nullable: true },
          event_end: { type: "STRING", nullable: true },
          venue: { type: "STRING", nullable: true },
          notes: { type: "STRING", nullable: true },
          charge_date: { type: "STRING", nullable: true },
          cancel_url: { type: "STRING", nullable: true },
          repeat_frequency: {
            type: "STRING",
            enum: ["none", "daily", "weekly", "monthly", "yearly"],
          },
          repeat_interval: { type: "INTEGER" },
          repeat_until: { type: "STRING", nullable: true },
        },
        required: [
          "item_type",
          "title",
          "is_all_day",
          "event_start",
          "event_end",
          "venue",
          "notes",
          "charge_date",
          "cancel_url",
          "repeat_frequency",
          "repeat_interval",
          "repeat_until",
        ],
      },
    },
  },
  required: ["items"],
};

function buildUserPrompt(localIso: string, timezone: string, captureMode: CaptureMode): string {
  const modeHint =
    captureMode === "task"
      ? "The user selected TASK mode: extract each task as item_type='task' with its title, due date in event_start, optional event_end, notes, and any repeat schedule."
      : "The user selected EVENT / BILL mode: prefer 'event' or 'kill_switch', EXCEPT if the image is unmistakably a checkbox/to-do checklist (like a notes app checklist), in which case extract each checklist row as its own 'task' item.";
  return [
    `Device current local datetime: ${localIso}`,
    `Device IANA timezone: ${timezone}`,
    modeHint,
    'Return valid JSON of the form {"items": [...]} containing every distinct item shown.',
  ].join("\n");
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const match = /^```(?:json)?\s*\n?([\s\S]*?)\n?```$/.exec(trimmed);
  if (match && match[1]) {
    return match[1].trim();
  }
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start !== -1 && end > start) {
    return trimmed.slice(start, end + 1);
  }
  return trimmed;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function cleanStr(v: unknown): string | null {
  if (typeof v !== "string") {
    return null;
  }
  const trimmed = v.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseItemType(v: unknown): ItemType {
  if (v === "event" || v === "kill_switch" || v === "task") {
    return v;
  }
  return "event";
}

function parseRepeatFreq(v: unknown): RepeatFrequency {
  if (v === "daily" || v === "weekly" || v === "monthly" || v === "yearly") {
    return v;
  }
  return "none";
}

function parseExtractedItems(rawText: string, fallbackIso: string): ExtractedItemPreview[] {
  const cleaned = stripJsonFences(rawText);
  let decoded: unknown;
  try {
    decoded = JSON.parse(cleaned);
  } catch {
    throw new Error("AI model returned invalid JSON.");
  }

  const rawList: unknown[] =
    isRecord(decoded) && Array.isArray(decoded.items)
      ? decoded.items
      : isRecord(decoded)
        ? [decoded]
        : [];

  const results: ExtractedItemPreview[] = [];
  for (const entry of rawList) {
    if (!isRecord(entry)) {
      continue;
    }
    const title = cleanStr(entry.title);
    if (!title) {
      continue;
    }
    const itemType = parseItemType(entry.item_type);
    const repeatFreq = parseRepeatFreq(entry.repeat_frequency);
    const rawInterval = typeof entry.repeat_interval === "number" ? entry.repeat_interval : 1;
    const isAllDay = typeof entry.is_all_day === "boolean" ? entry.is_all_day : false;

    const eventStart =
      itemType === "kill_switch" ? null : cleanStr(entry.event_start) ?? fallbackIso;
    const chargeDate =
      itemType === "kill_switch" ? cleanStr(entry.charge_date) ?? fallbackIso : null;

    results.push({
      item_type: itemType,
      title,
      is_all_day: isAllDay,
      event_start: eventStart,
      event_end: itemType === "kill_switch" ? null : cleanStr(entry.event_end),
      venue: itemType === "event" ? cleanStr(entry.venue) : null,
      notes: cleanStr(entry.notes),
      charge_date: chargeDate,
      cancel_url: itemType === "kill_switch" ? cleanStr(entry.cancel_url) : null,
      repeat_frequency: repeatFreq,
      repeat_interval: repeatFreq === "none" ? 1 : Math.max(1, Math.min(365, Math.round(rawInterval))),
      repeat_until: repeatFreq === "none" ? null : cleanStr(entry.repeat_until),
    });
  }

  if (results.length === 0) {
    throw new Error("AI extraction did not find any recognizable items in this image.");
  }
  return results;
}

async function fetchJsonWithTimeout(
  provider: string,
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    const reason =
      err instanceof Error && err.name === "AbortError"
        ? "Request timed out."
        : err instanceof Error
          ? err.message
          : "Network error.";
    throw new RetryableProviderError(provider, null, reason);
  } finally {
    clearTimeout(timer);
  }

  const rawText = await response.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    parsed = null;
  }

  if (response.status === 429 || response.status >= 500) {
    const errMsg =
      isRecord(parsed) && isRecord(parsed.error) && typeof parsed.error.message === "string"
        ? parsed.error.message.slice(0, 180)
        : `HTTP ${response.status}`;
    const retryAfterHeader = response.headers.get("retry-after");
    let retryAt: string | null = null;
    if (retryAfterHeader) {
      const secs = Number.parseFloat(retryAfterHeader);
      if (!Number.isNaN(secs) && secs > 0) {
        retryAt = new Date(Date.now() + secs * 1000).toISOString();
      }
    }
    throw new RetryableProviderError(provider, response.status, errMsg, retryAt);
  }

  if (!response.ok) {
    const errMsg =
      isRecord(parsed) && isRecord(parsed.error) && typeof parsed.error.message === "string"
        ? parsed.error.message.slice(0, 180)
        : `HTTP ${response.status}`;
    const lowerErr = errMsg.toLowerCase();
    if (
      response.status === 404 ||
      lowerErr.includes("no longer available") ||
      lowerErr.includes("is not found") ||
      lowerErr.includes("deprecated")
    ) {
      throw new RetryableProviderError(provider, response.status, errMsg);
    }
    throw new LocalVisionError(response.status, "VISION_REJECTED", `${provider}: ${errMsg}`);
  }

  if (!isRecord(parsed)) {
    throw new LocalVisionError(422, "INVALID_RESPONSE", `${provider} returned non-object JSON.`);
  }
  return parsed;
}

async function callGemini(
  apiKey: string,
  base64Image: string,
  mimeType: string,
  userPrompt: string,
  fallbackIso: string,
): Promise<ExtractedItemPreview[]> {
  let lastRetryable: RetryableProviderError | null = null;
  const orderedModels = preferredGeminiModel
    ? [preferredGeminiModel, ...GEMINI_MODELS.filter((m) => m !== preferredGeminiModel)]
    : GEMINI_MODELS;

  for (const modelName of orderedModels) {
    const generationConfig: Record<string, unknown> = {
      temperature: 0.1,
      mediaResolution: "MEDIA_RESOLUTION_MEDIUM",
      responseMimeType: "application/json",
      responseSchema: GEMINI_BATCH_SCHEMA,
    };
    if (modelName.startsWith("gemini-3")) {
      generationConfig.thinkingConfig = { thinkingLevel: "LOW" };
    } else if (modelName.startsWith("gemini-2.5")) {
      generationConfig.thinkingConfig = { thinkingBudget: 0 };
    }
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`;
    try {
      const data = await fetchJsonWithTimeout(
        "gemini",
        url,
        {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        {
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [
            {
              role: "user",
              parts: [
                { text: userPrompt },
                { inline_data: { mime_type: mimeType, data: base64Image } },
              ],
            },
          ],
          generationConfig,
        },
      );
      const candidates = data.candidates;
      if (!Array.isArray(candidates) || !isRecord(candidates[0])) {
        throw new Error("Gemini response missing candidates.");
      }
      const content = candidates[0].content;
      if (!isRecord(content) || !Array.isArray(content.parts) || !isRecord(content.parts[0])) {
        throw new Error("Gemini response missing content parts.");
      }
      const text = content.parts[0].text;
      if (typeof text !== "string") {
        throw new Error("Gemini response text is not a string.");
      }
      preferredGeminiModel = modelName;
      return parseExtractedItems(text, fallbackIso);
    } catch (err) {
      if (err instanceof RetryableProviderError) {
        if (preferredGeminiModel === modelName) {
          preferredGeminiModel = null;
        }
        lastRetryable = err;
        continue;
      }
      throw err;
    }
  }
  throw lastRetryable ?? new RetryableProviderError("gemini", 503, "All Gemini models failed.");
}

async function callOpenAI(
  apiKey: string,
  base64Image: string,
  mimeType: string,
  userPrompt: string,
  fallbackIso: string,
): Promise<ExtractedItemPreview[]> {
  const dataUri = `data:${mimeType};base64,${base64Image}`;
  const data = await fetchJsonWithTimeout(
    "openai",
    "https://api.openai.com/v1/chat/completions",
    {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    {
      model: preferredOpenAIModel ?? OPENAI_MODEL,
      temperature: 0.1,
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "dropdate_batch_extraction",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              items: { type: "array", items: ITEM_JSON_SCHEMA },
            },
            required: ["items"],
          },
        },
      },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content: [
            { type: "text", text: userPrompt },
            { type: "image_url", image_url: { url: dataUri } },
          ],
        },
      ],
    },
  );
  const choices = data.choices;
  if (!Array.isArray(choices) || !isRecord(choices[0]) || !isRecord(choices[0].message)) {
    throw new Error("OpenAI response missing message.");
  }
  const content = choices[0].message.content;
  if (typeof content !== "string") {
    throw new Error("OpenAI content is not a string.");
  }
  return parseExtractedItems(content, fallbackIso);
}

async function callOpenRouter(
  apiKey: string,
  base64Image: string,
  mimeType: string,
  userPrompt: string,
  fallbackIso: string,
): Promise<ExtractedItemPreview[]> {
  const dataUri = `data:${mimeType};base64,${base64Image}`;
  const data = await fetchJsonWithTimeout(
    "openrouter",
    "https://openrouter.ai/api/v1/chat/completions",
    {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      "X-Title": "Before48",
    },
    {
      model: OPENROUTER_MODEL,
      temperature: 0.1,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content: [
            { type: "text", text: userPrompt },
            { type: "image_url", image_url: { url: dataUri } },
          ],
        },
      ],
    },
  );
  const choices = data.choices;
  if (!Array.isArray(choices) || !isRecord(choices[0]) || !isRecord(choices[0].message)) {
    throw new Error("OpenRouter response missing message.");
  }
  const content = choices[0].message.content;
  if (typeof content !== "string") {
    throw new Error("OpenRouter content is not a string.");
  }
  return parseExtractedItems(content, fallbackIso);
}

export async function extractScreenshotOnDevice(
  uri: string,
  mimeType: string,
  captureMode: CaptureMode = "event_or_kill_switch",
): Promise<ExtractPreviewResponse> {
  const keys = await getVisionKeys();
  const candidates: { name: "gemini" | "openai" | "openrouter"; key: string }[] = [];
  if (keys.geminiKey) {
    candidates.push({ name: "gemini", key: keys.geminiKey });
  }
  if (keys.openaiKey) {
    candidates.push({ name: "openai", key: keys.openaiKey });
  }
  if (keys.openrouterKey) {
    candidates.push({ name: "openrouter", key: keys.openrouterKey });
  }

  if (candidates.length === 0) {
    throw new LocalVisionError(
      400,
      "VISION_NOT_CONFIGURED",
      "No Vision API key configured. Tap the Key icon to add Gemini, OpenAI, or OpenRouter — or use Manual Entry.",
    );
  }

  const file = new File(uri);
  const base64Image = await file.base64();
  const timezone = getDeviceTimezone();
  const localIso = formatLocalIsoWithOffset(new Date());
  const userPrompt = buildUserPrompt(localIso, timezone, captureMode);
  const safeMime = mimeType && mimeType.trim() ? mimeType : "image/jpeg";

  const failures: ProviderFailureDetail[] = [];
  for (const candidate of candidates) {
    try {
      let items: ExtractedItemPreview[];
      if (candidate.name === "gemini") {
        items = await callGemini(candidate.key, base64Image, safeMime, userPrompt, localIso);
      } else if (candidate.name === "openai") {
        items = await callOpenAI(candidate.key, base64Image, safeMime, userPrompt, localIso);
      } else {
        items = await callOpenRouter(candidate.key, base64Image, safeMime, userPrompt, localIso);
      }
      return {
        items,
        provider_used: candidate.name,
        timezone,
      };
    } catch (err) {
      if (err instanceof RetryableProviderError) {
        failures.push({
          provider: err.provider,
          status_code: err.statusCode,
          reason: err.message,
          retry_at: err.retryAt,
        });
        continue;
      }
      throw err;
    }
  }

  throw new LocalVisionError(
    503,
    "ALL_PROVIDERS_FAILED",
    "All configured AI providers are temporarily unavailable or rate-limited. Retry shortly or add manually.",
    failures,
  );
}

async function fetchGetJsonWithTimeout(
  url: string,
  headers: Record<string, string>,
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, {
      method: "GET",
      headers,
      signal: controller.signal,
    });
    const text = await response.text();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    return { ok: response.ok, status: response.status, data: parsed };
  } finally {
    clearTimeout(timer);
  }
}

function extractApiError(data: unknown, status: number): string {
  if (isRecord(data) && isRecord(data.error) && typeof data.error.message === "string") {
    return data.error.message.slice(0, 140);
  }
  if (isRecord(data) && typeof data.message === "string") {
    return data.message.slice(0, 140);
  }
  return `HTTP ${status}`;
}

async function testGeminiKey(apiKey: string): Promise<VisionKeyTestResult> {
  try {
    const res = await fetchGetJsonWithTimeout(
      "https://generativelanguage.googleapis.com/v1beta/models",
      { "x-goog-api-key": apiKey },
    );
    if (!res.ok) {
      return {
        provider: "gemini",
        label: "Gemini",
        ok: false,
        detectedModel: null,
        availableCount: 0,
        message: extractApiError(res.data, res.status),
      };
    }
    const rawModels =
      isRecord(res.data) && Array.isArray(res.data.models) ? res.data.models : [];
    const usableNames: string[] = [];
    for (const entry of rawModels) {
      if (!isRecord(entry) || typeof entry.name !== "string") {
        continue;
      }
      const methods = Array.isArray(entry.supportedGenerationMethods)
        ? entry.supportedGenerationMethods
        : [];
      if (!methods.includes("generateContent")) {
        continue;
      }
      const shortName = entry.name.replace(/^models\//, "");
      const lower = shortName.toLowerCase();
      if (
        !lower.includes("gemini") ||
        lower.includes("embedding") ||
        lower.includes("tts") ||
        lower.includes("imagen") ||
        lower.includes("aqa")
      ) {
        continue;
      }
      usableNames.push(shortName);
    }

    const best =
      GEMINI_MODELS.find((m) => usableNames.includes(m)) ??
      usableNames.find((m) => m.includes("flash")) ??
      usableNames[0] ??
      null;

    if (best) {
      preferredGeminiModel = best;
    }

    return {
      provider: "gemini",
      label: "Gemini",
      ok: true,
      detectedModel: best,
      availableCount: usableNames.length,
      message: best
        ? `Valid key · ${usableNames.length} model${usableNames.length === 1 ? "" : "s"} available`
        : "Valid key, but no Gemini vision model detected.",
    };
  } catch (err) {
    return {
      provider: "gemini",
      label: "Gemini",
      ok: false,
      detectedModel: null,
      availableCount: 0,
      message:
        err instanceof Error && err.name === "AbortError"
          ? "Request timed out."
          : err instanceof Error
            ? err.message
            : "Network error.",
    };
  }
}

async function testOpenAIKey(apiKey: string): Promise<VisionKeyTestResult> {
  try {
    const res = await fetchGetJsonWithTimeout("https://api.openai.com/v1/models", {
      Authorization: `Bearer ${apiKey}`,
    });
    if (!res.ok) {
      return {
        provider: "openai",
        label: "OpenAI",
        ok: false,
        detectedModel: null,
        availableCount: 0,
        message: extractApiError(res.data, res.status),
      };
    }
    const rawModels = isRecord(res.data) && Array.isArray(res.data.data) ? res.data.data : [];
    const ids: string[] = [];
    for (const entry of rawModels) {
      if (isRecord(entry) && typeof entry.id === "string") {
        ids.push(entry.id);
      }
    }
    const best =
      OPENAI_PREFERRED_MODELS.find((m) => ids.includes(m)) ??
      ids.find((id) => id.includes("gpt-4o") || id.includes("gpt-4.1")) ??
      OPENAI_MODEL;

    preferredOpenAIModel = best;
    return {
      provider: "openai",
      label: "OpenAI",
      ok: true,
      detectedModel: best,
      availableCount: ids.length,
      message: `Valid key · ${ids.length} model${ids.length === 1 ? "" : "s"} available`,
    };
  } catch (err) {
    return {
      provider: "openai",
      label: "OpenAI",
      ok: false,
      detectedModel: null,
      availableCount: 0,
      message:
        err instanceof Error && err.name === "AbortError"
          ? "Request timed out."
          : err instanceof Error
            ? err.message
            : "Network error.",
    };
  }
}

async function testOpenRouterKey(apiKey: string): Promise<VisionKeyTestResult> {
  try {
    const res = await fetchGetJsonWithTimeout("https://openrouter.ai/api/v1/auth/key", {
      Authorization: `Bearer ${apiKey}`,
      "X-Title": "Before48",
    });
    if (!res.ok) {
      return {
        provider: "openrouter",
        label: "OpenRouter",
        ok: false,
        detectedModel: null,
        availableCount: 0,
        message: extractApiError(res.data, res.status),
      };
    }
    return {
      provider: "openrouter",
      label: "OpenRouter",
      ok: true,
      detectedModel: OPENROUTER_MODEL,
      availableCount: 1,
      message: "Valid key · Ready for vision fallback",
    };
  } catch (err) {
    return {
      provider: "openrouter",
      label: "OpenRouter",
      ok: false,
      detectedModel: null,
      availableCount: 0,
      message:
        err instanceof Error && err.name === "AbortError"
          ? "Request timed out."
          : err instanceof Error
            ? err.message
            : "Network error.",
    };
  }
}

export async function testVisionApiKeys(keys: {
  geminiKey?: string | null;
  openaiKey?: string | null;
  openrouterKey?: string | null;
}): Promise<VisionKeyTestResult[]> {
  const jobs: Promise<VisionKeyTestResult>[] = [];
  const g = keys.geminiKey?.trim();
  const o = keys.openaiKey?.trim();
  const r = keys.openrouterKey?.trim();
  if (g) {
    jobs.push(testGeminiKey(g));
  }
  if (o) {
    jobs.push(testOpenAIKey(o));
  }
  if (r) {
    jobs.push(testOpenRouterKey(r));
  }
  if (jobs.length === 0) {
    return [];
  }
  return Promise.all(jobs);
}
