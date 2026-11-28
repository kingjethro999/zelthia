import type { TriageLevel } from "./types";

const TRIAGE_RE = /\[TRIAGE:\s*(LOW|MODERATE|URGENT)\]/i;

/** Removes app control tags, including a payload interrupted mid-stream. */
export function stripTags(raw: string): string {
  return raw
    .replace(/\[TRIAGE:[^\]\r\n]*\]?/gi, "")
    .replace(/\[REFERRAL:\s*(?:\{[\s\S]*?(?:\}\]|$)|$)/gi, "")
    .trim();
}

// Match literal code and link destinations first. Only edit the surrounding prose.
const REPLY_PART =
  /(`+)[\s\S]*?(?:\1(?!`)|$)|\]\((?:[^()\s]|\([^()\s]*\))*\)?|https?:\/\/[^\s)<]+|([^\S\r\n]*)([–—])([^\S\r\n]*)/gu;

export function replyText(raw: string, partial = false): string {
  if (partial) {
    const open = raw.lastIndexOf("[");
    if (
      open >= 0 &&
      raw.length - open <= "[REFERRAL:".length &&
      ["[TRIAGE:", "[REFERRAL:"].some((tag) =>
        tag.startsWith(raw.slice(open).toUpperCase()),
      )
    ) {
      raw = raw.slice(0, open);
    }
  }
  const text = stripTags(raw);
  if (!/[–—]/u.test(text)) return text;
  // A chunk ending in a dash needs its right neighbour to distinguish a range,
  // a minus sign and a pause. The next chunk or the final parse completes it.
  const ready = partial ? text.replace(/[\s–—]+$/u, "") : text;
  return ready.replace(
    REPLY_PART,
    (match, _code, before, dash, after, offset: number) => {
      if (!dash) return match;
      const left = ready.slice(Math.max(0, offset - 40), offset);
      const prev = left.slice(-1);
      const next = ready.charAt(offset + match.length);
      if (
        /[\p{Nd}+\-−]/u.test(next) &&
        /\p{Nd}(?:[^\S\r\n]?[\p{L}°%/]+)?$/u.test(left)
      ) {
        return before + "-" + after;
      }
      if (
        (dash === "–" || !after) &&
        /\p{Nd}/u.test(next) &&
        (before || !prev || /[\s([=:<>≤≥]/u.test(prev))
      ) {
        return before + "-" + after;
      }
      if (!prev || /[\r\n]/.test(prev)) return before + (next ? "- " : "-");
      if (dash === "–" && !before && !after) return "-";
      if (!next || /[\r\n.,;:!?)]/.test(next)) return "";
      if (/[.,;:!?]/.test(prev)) return " ";
      return ", ";
    },
  );
}

export function parseAiResponse(
  raw: string,
  localEmergencyNumber?: string | null,
): {
  message: string;
  triageLevel: TriageLevel;
} {
  const match = raw.match(TRIAGE_RE);
  let triageLevel: TriageLevel = "low";
  if (match) {
    triageLevel = match[1].toLowerCase() as TriageLevel;
  } else {
    const lower = raw.toLowerCase();
    if (
      (localEmergencyNumber &&
        lower.includes("call " + localEmergencyNumber)) ||
      /(emergency (department|room|unit|services)|life-threatening|ambulance)/.test(
        lower,
      )
    ) {
      triageLevel = "urgent";
    } else if (
      /(see a doctor|consult a doctor|within 24|within 48|healthcare provider)/.test(
        lower,
      )
    ) {
      triageLevel = "moderate";
    }
  }
  return { message: replyText(raw), triageLevel };
}
