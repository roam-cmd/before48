import type { ItemResponse, RepeatFrequency } from "../types/api";

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function foldIcsLine(line: string): string {
  if (line.length <= 75) {
    return line;
  }
  const chunks: string[] = [line.slice(0, 75)];
  let pos = 75;
  while (pos < line.length) {
    chunks.push(` ${line.slice(pos, pos + 74)}`);
    pos += 74;
  }
  return chunks.join("\r\n");
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatUtcTimestamp(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}` +
    `T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`
  );
}

function formatDateOnly(date: Date): string {
  return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}`;
}

function buildRrule(
  freq: RepeatFrequency,
  interval: number,
  untilIso: string | null,
  isAllDay: boolean,
): string | null {
  if (freq === "none") {
    return null;
  }
  const parts = [`FREQ=${freq.toUpperCase()}`];
  if (interval > 1) {
    parts.push(`INTERVAL=${interval}`);
  }
  if (untilIso) {
    const until = new Date(untilIso);
    if (!Number.isNaN(until.getTime())) {
      parts.push(
        isAllDay ? `UNTIL=${formatDateOnly(until)}` : `UNTIL=${formatUtcTimestamp(until)}`,
      );
    }
  }
  return `RRULE:${parts.join(";")}`;
}

export function generateLocalIcs(item: ItemResponse): { content: string; filename: string } {
  if (item.item_type !== "event") {
    throw new Error("Only Event items can be exported as .ics files.");
  }
  if (!item.event_start) {
    throw new Error("Event is missing a start date.");
  }
  const start = new Date(item.event_start);
  if (Number.isNaN(start.getTime())) {
    throw new Error("Event has an invalid start date.");
  }

  let end: Date;
  if (item.event_end) {
    const parsedEnd = new Date(item.event_end);
    end =
      !Number.isNaN(parsedEnd.getTime()) && parsedEnd.getTime() >= start.getTime()
        ? parsedEnd
        : new Date(start.getTime() + 3600000);
  } else if (item.is_all_day) {
    end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
  } else {
    end = new Date(start.getTime() + 3600000);
  }

  if (item.is_all_day && formatDateOnly(end) <= formatDateOnly(start)) {
    end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
  }

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Before48//Standalone Android//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${item.id}@before48.app`,
    `DTSTAMP:${formatUtcTimestamp(new Date())}`,
    item.is_all_day
      ? `DTSTART;VALUE=DATE:${formatDateOnly(start)}`
      : `DTSTART:${formatUtcTimestamp(start)}`,
    item.is_all_day
      ? `DTEND;VALUE=DATE:${formatDateOnly(end)}`
      : `DTEND:${formatUtcTimestamp(end)}`,
    `SUMMARY:${escapeIcsText(item.title)}`,
  ];

  if (item.venue) {
    lines.push(`LOCATION:${escapeIcsText(item.venue)}`);
  }
  if (item.notes) {
    lines.push(`DESCRIPTION:${escapeIcsText(item.notes)}`);
  }
  const rrule = buildRrule(
    item.repeat_frequency,
    item.repeat_interval,
    item.repeat_until,
    item.is_all_day,
  );
  if (rrule) {
    lines.push(rrule);
  }

  lines.push("END:VEVENT", "END:VCALENDAR");

  const slug = item.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  const filename = `${slug || "before48-event"}.ics`;
  return {
    content: `${lines.map(foldIcsLine).join("\r\n")}\r\n`,
    filename,
  };
}
