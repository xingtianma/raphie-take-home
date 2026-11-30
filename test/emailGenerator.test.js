import { test } from "node:test";
import assert from "node:assert/strict";
import {
  generateEmail,
  cleanOutput,
  applySafeFixes,
} from "../src/emailGenerator.js";

const INPUTS = {
  recipientName: "Jane Doe",
  companyName: "Riverline Sportsbook",
};
const PROMPT = { system: "system prompt", user: "user prompt" };

const GOOD_EMAIL = `Hi Jane,

I'm reaching out from Raphie. We help sportsbook teams automate verification, withdrawal, and promo questions.

Riverline Sportsbook looks like a strong fit given its volume on big game days. Would you be open to a 15-minute call next week?

Best,
Raphie`;

const EM_DASH_EMAIL = GOOD_EMAIL.replace("Raphie. We", "Raphie \u2014 we");
const longSentence = `${Array.from({ length: 31 }, (_, i) => `word${i}`).join(" ")}.`;
const LONG_SENTENCE_EMAIL = GOOD_EMAIL.replace(
  "Best,",
  `${longSentence}\n\nBest,`,
);

// Returns each response in order (repeating the last) and records a snapshot of the messages sent.
function scripted(...responses) {
  const calls = [];
  const complete = async (messages) => {
    calls.push(structuredClone(messages));
    return responses[Math.min(calls.length - 1, responses.length - 1)];
  };
  complete.calls = calls;
  return complete;
}

const run = (complete) =>
  generateEmail({ prompt: PROMPT, inputs: INPUTS, complete });

test("returns the first draft when it passes", async () => {
  const complete = scripted(GOOD_EMAIL);
  const result = await run(complete);
  assert.equal(result.valid, true);
  assert.equal(result.attempts, 1);
  assert.equal(complete.calls.length, 1);
});

test("sends violations back in the same conversation and accepts the revision", async () => {
  const complete = scripted(EM_DASH_EMAIL, GOOD_EMAIL);
  const result = await run(complete);
  assert.equal(result.valid, true);
  assert.equal(result.attempts, 2);

  const secondCall = complete.calls[1];
  assert.equal(secondCall.at(-2).role, "assistant");
  assert.equal(secondCall.at(-2).content, EM_DASH_EMAIL);
  assert.match(secondCall.at(-1).content, /em dash/);
});

test("falls back to safe local fixes after max attempts", async () => {
  const complete = scripted(EM_DASH_EMAIL);
  const result = await run(complete);
  assert.equal(complete.calls.length, 3);
  assert.equal(result.valid, true);
  assert.equal(result.fixedLocally, true);
  assert.equal(result.email.includes("\u2014"), false);
});

test("reports violations that cannot be fixed safely", async () => {
  const result = await run(scripted(LONG_SENTENCE_EMAIL));
  assert.equal(result.valid, false);
  assert.ok(result.violations.some((v) => v.rule === "sentence_length"));
});

test("cleanOutput strips code fences and subject lines", () => {
  assert.equal(cleanOutput("```\nSubject: Hello\n\nHi Jane,\n```"), "Hi Jane,");
});

test("applySafeFixes handles only mechanical issues", () => {
  const input =
    "Great to meet you! Thanks! Furthermore, we help. A fantastic fit \u2014 really.";
  assert.equal(
    applySafeFixes(input),
    "Great to meet you! Thanks. We help. A great fit, really.",
  );
});
