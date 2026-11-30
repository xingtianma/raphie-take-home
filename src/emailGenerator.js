/**
 * Generates an email, validates it, and asks the model to revise until it passes.
 *
 * - Revisions continue the same conversation (draft as an assistant turn, violations
 *   as a user turn), so the model edits its draft rather than starting over.
 * - After maxAttempts, the best draft (fewest violations) gets safe local fixes for
 *   purely mechanical issues. Long sentences and repeated starters can't be fixed
 *   safely without rewriting, so those are reported rather than patched.
 */

import { validateEmail } from "./validator.js";
import { buildRevisionMessage } from "./promptBuilder.js";

const DEFAULT_MAX_ATTEMPTS = 3;

/** Strips wrappers models sometimes add despite instructions: code fences, a subject line. */
export function cleanOutput(text) {
  return String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .trim()
    .replace(/^```[a-z]*\n?/i, "")
    .replace(/\n?```$/, "")
    .replace(/^\s*subject:.*\n+/i, "")
    .trim();
}

/** Mechanical fixes only: they can't change meaning, just punctuation and word choice. */
export function applySafeFixes(email) {
  let exclamationsSeen = 0;
  return email
    .replace(/\s*\u2014\s*/g, ", ")
    .replace(/!/g, () => (++exclamationsSeen > 1 ? "." : "!"))
    .replace(/(?<!\p{L})fantastic(?!\p{L})/giu, (match) =>
      match[0] === "F" ? "Great" : "great",
    )
    .replace(
      /(^|[.!?]\s+)(?:Furthermore|Additionally),?\s+(\p{L})/gmu,
      (_, lead, next) => lead + next.toUpperCase(),
    );
}

export async function generateEmail({
  prompt,
  inputs,
  complete,
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  log = () => {},
}) {
  const context = {
    recipientName: inputs.recipientName,
    companyName: inputs.companyName,
  };
  const messages = [
    { role: "system", content: prompt.system },
    { role: "user", content: prompt.user },
  ];
  let best = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const email = cleanOutput(await complete(messages));
    const { valid, violations } = validateEmail(email, context);

    log(
      `generation attempt ${attempt}: ${valid ? "passed all checks" : `${violations.length} violation(s)`}`,
    );
    violations.forEach((v) => log(`  ${v.rule}: ${v.message}`));

    if (!best || violations.length < best.violations.length)
      best = { email, violations };
    if (valid)
      return {
        email,
        valid: true,
        violations: [],
        attempts: attempt,
        fixedLocally: false,
      };

    if (attempt < maxAttempts) {
      messages.push(
        { role: "assistant", content: email },
        { role: "user", content: buildRevisionMessage(violations) },
      );
    }
  }

  const fixed = applySafeFixes(best.email);
  const recheck = validateEmail(fixed, context);
  log(
    `applied local fixes: ${recheck.valid ? "now passes" : `${recheck.violations.length} violation(s) remain`}`,
  );

  return {
    email: fixed,
    valid: recheck.valid,
    violations: recheck.violations,
    attempts: maxAttempts,
    fixedLocally: fixed !== best.email,
  };
}
