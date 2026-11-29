/**
 * Deterministic checks for Raphie's outbound email rules.
 *
 * Sentence-splitting decisions (they affect every rule, so they're documented here):
 * - All text is checked, including the greeting ("Hi Jane,") and sign-off.
 * - Blank lines separate paragraphs and always end a sentence, so a greeting on its own
 *   paragraph is its own unit. Single line breaks are treated as soft wraps, so
 *   hard-wrapped output can't hide a long sentence. ("Best,\nRaphie" becomes one unit.)
 * - Within a line, a sentence ends at . ! or ? followed by whitespace, unless the
 *   preceding token is a known abbreviation (e.g., i.e., U.S.) or the next word is lowercase.
 * - A word is a whitespace-separated token containing a letter or digit, so hyphenated
 *   compounds ("15-minute") count as one word, matching common word counters.
 * - First-word comparisons are case-insensitive and ignore surrounding punctuation.
 * When the splitter is unsure it merges rather than splits, which errs toward flagging
 * a long sentence rather than letting a rule violation through.
 */

const EM_DASH = "\u2014";
const MAX_WORDS_PER_SENTENCE = 30;
const MAX_EXCLAMATIONS = 1;
const BANNED_STARTERS = new Set(["furthermore", "additionally"]);
const ABBREVIATIONS = new Set([
  "e.g.",
  "i.e.",
  "vs.",
  "mr.",
  "mrs.",
  "ms.",
  "dr.",
  "u.s.",
  "u.k.",
  "e.u.",
]);
const LIST_MARKER = /^\s*(?:[-*\u2022]|\d+[.)])\s+/;
const SENTENCE_BOUNDARY = /[.!?]+["')\]]*\s+/g;

export function normalizeText(text) {
  return String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"');
}

function splitLine(line) {
  const parts = [];
  let start = 0;
  for (const match of line.matchAll(SENTENCE_BOUNDARY)) {
    const end = match.index + match[0].length;
    const candidate = line.slice(start, end).trim();
    const lastToken = candidate.split(/\s+/).pop().toLowerCase();
    const nextChar = line[end] ?? "";
    if (ABBREVIATIONS.has(lastToken) || /\p{Ll}/u.test(nextChar)) continue;
    parts.push(candidate);
    start = end;
  }
  const rest = line.slice(start).trim();
  if (rest) parts.push(rest);
  return parts;
}

export function splitSentences(text) {
  const sentences = [];
  // Blank lines separate paragraphs. Single line breaks inside a paragraph are
  // treated as soft wraps, so a hard-wrapped sentence still counts as one.
  for (const paragraph of normalizeText(text).split(/\n\s*\n/)) {
    const joined = paragraph
      .split("\n")
      .map((line) => line.replace(LIST_MARKER, "").trim())
      .filter(Boolean)
      .join(" ");
    if (joined) sentences.push(...splitLine(joined));
  }
  return sentences;
}

export function countWords(sentence) {
  return sentence.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token))
    .length;
}

export function firstWord(sentence) {
  const token = sentence.trim().split(/\s+/)[0] ?? "";
  return token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "").toLowerCase();
}

function excerpt(sentence, max = 100) {
  return sentence.length <= max ? sentence : `${sentence.slice(0, max - 3)}...`;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Case-insensitive match that won't fire inside a longer word ("Jane" won't match "Janet").
function containsPhrase(text, phrase) {
  const pattern = escapeRegExp(normalizeText(phrase).trim()).replace(
    /\s+/g,
    "\\s+",
  );
  return new RegExp(
    `(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`,
    "iu",
  ).test(text);
}

/**
 * Returns { valid, violations, sentences }. Each violation has a rule id and a
 * message written so it can be fed back to the model verbatim as revision feedback.
 */
export function validateEmail(email, { recipientName, companyName } = {}) {
  const text = normalizeText(email);
  const sentences = splitSentences(text);
  const violations = [];
  const add = (rule, message) => violations.push({ rule, message });

  if (sentences.length === 0) {
    add("empty", "The email is empty.");
    return { valid: false, violations, sentences };
  }

  for (const sentence of sentences) {
    if (sentence.includes(EM_DASH)) {
      add("em_dash", `Contains an em dash: "${excerpt(sentence)}"`);
    }
    if (/(?<!\p{L})fantastic/iu.test(sentence)) {
      add(
        "banned_word",
        `Contains the word "fantastic": "${excerpt(sentence)}"`,
      );
    }
    if (BANNED_STARTERS.has(firstWord(sentence))) {
      add(
        "banned_starter",
        `Sentence starts with "${sentence.split(/\s+/)[0]}": "${excerpt(sentence)}"`,
      );
    }
    const words = countWords(sentence);
    if (words > MAX_WORDS_PER_SENTENCE) {
      add(
        "sentence_length",
        `Sentence has ${words} words (max ${MAX_WORDS_PER_SENTENCE}): "${excerpt(sentence)}"`,
      );
    }
  }

  const exclamations = (text.match(/!/g) ?? []).length;
  if (exclamations > MAX_EXCLAMATIONS) {
    add(
      "exclamation_limit",
      `Contains ${exclamations} exclamation marks (max ${MAX_EXCLAMATIONS}).`,
    );
  }

  for (let i = 1; i < sentences.length; i++) {
    const previous = firstWord(sentences[i - 1]);
    const current = firstWord(sentences[i]);
    if (current && current === previous) {
      add(
        "repeated_starter",
        `Consecutive sentences both start with "${current}": "${excerpt(sentences[i - 1])}" / "${excerpt(sentences[i])}"`,
      );
    }
  }

  if (recipientName) {
    const firstName = recipientName.trim().split(/\s+/)[0];
    if (!containsPhrase(text, firstName)) {
      add(
        "missing_recipient",
        `Does not address the recipient by name ("${firstName}").`,
      );
    }
  }
  if (companyName && !containsPhrase(text, companyName)) {
    add(
      "missing_company",
      `Does not mention the company name exactly as "${companyName}".`,
    );
  }
  if (!/\b(call|chat|meet|meeting|conversation)\b/i.test(text)) {
    add("missing_cta", "Does not suggest a call or meeting.");
  }

  return { valid: violations.length === 0, violations, sentences };
}
