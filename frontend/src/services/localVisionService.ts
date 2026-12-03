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

const GEMINI_MODELS = ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"];
const OPENAI_MODEL = "gpt-4o-mini";
const OPENROUTER_MODEL = "anthropic/claude-3.5-sonnet";
const REQUEST_TIMEOUT_MS = 45000;

const SYSTEM_PROMPT = [
  'You are Before48, a screenshot extraction engine. Extract EVERY distinct item visible in the screenshot and return ONLY valid JSON matching {"items": [...]}.',
  "- If the image shows a single event, trial, or task, return a 1-element 'items' array.",
  "- If the image shows MULTIPLE items (e.g. a checklist/to-do list with checkboxes, a class timetable, or a multi-event flyer), return EACH distinct item as its own object in 'items'. NEVER merge multiple checklist items into one item's notes.",
  "Classify each item into one of three types:",
  "1) 'event': concerts, meetups, flights, bookings, appointments, classes, deadlines, or calendar invites. Set title, is_all_day, event_start (ISO-8601 with timezone offset), optional event_end, optional venue, optional notes. Set charge_date and cancel_url to null.",
  "2) 'kill_switch': free trials, subscriptions, or upcoming auto-renewals. Set title to the service name, charge_date (ISO-8601 with timezone offset), is_all_day=true if only a date is shown, and cancel_url if known (otherwise null). Set event_start, event_end, venue to null.",
  "3) 'task': action items, checklists, checkbox lists, homework, habits, chores, or to-dos. Set title, event_start (ISO-8601 with timezone offset; if no date shown, use today in caller's timezone), optional event_end if a time range is shown, is_all_day=true if no clock time is shown, optional notes. Set venue, charge_date, cancel_url to null.",
  "4) Recurrence: if an item indicates a recurring schedule or habit (e.g. '1 concept/day', 'each day', 'daily', 'every 2 weeks', 'billed monthly', 'annual renewal'), set repeat_frequency ('daily'|'weekly'|'monthly'|'yearly'), repeat_interval (integer >= 1), and optional repeat_until (ISO-8601). Otherwise repeat_frequency='none', repeat_interval=1, repeat_until=null.",
  "Always resolve relative dates like 'tomorrow' or 'this Friday' using the caller's local datetime and timezone.",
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
    throw new RetryableProviderError(provider, response.status, errMsg);
  }

  if (!response.ok) {
    const errMsg =
      isRecord(parsed) && isRecord(parsed.error) && typeof parsed.error.message === "string"
        ? parsed.error.message.slice(0, 180)
        : `HTTP ${response.status}`;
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
  for (const modelName of GEMINI_MODELS) {
    const generationConfig: Record<string, unknown> = {
      temperature: 0.1,
      responseMimeType: "application/json",
      responseSchema: GEMINI_BATCH_SCHEMA,
    };
    if (modelName.startsWith("gemini-2.5")) {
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
      return parseExtractedItems(text, fallbackIso);
    } catch (err) {
      if (err instanceof RetryableProviderError) {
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
      model: OPENAI_MODEL,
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
