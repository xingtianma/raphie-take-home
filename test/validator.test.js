import { test } from "node:test";
import assert from "node:assert/strict";
import { validateEmail, splitSentences, countWords } from "../src/validator.js";

const CONTEXT = {
  recipientName: "Jane Doe",
  companyName: "Riverline Sportsbook",
};

const CLEAN_EMAIL = `Hi Jane,

I'm reaching out from Raphie. We help sportsbook teams automate verification, withdrawal, and promo questions.

Riverline Sportsbook looks like a strong fit given its volume on big game days. Would you be open to a 15-minute call next week?

Best,
Raphie`;

// Reference email #1 from the challenge instructions.
// Reference email #1 from the challenge instructions.
const REFERENCE_EMAIL_1 = `Hi Jane,

I'm reaching out from Raphie. We help support teams automate high-volume workflows like verification, withdrawals, promo eligibility, and account access, while keeping clean handoffs to human agents when a case needs review.

Given Riverline's customer-facing volume and the operational complexity that comes with US requirements, small reductions in handle time and repeat tickets can translate into a meaningful impact on cost and customer experience. Raphie focuses on fast containment for common questions, consistent policy aware replies, and escalation paths that preserve auditability for sensitive cases.

Would you be open to a quick 15-minute call next week to see if this could be useful?

Best,
Raphie`;

const rulesOf = (email, context = CONTEXT) =>
  validateEmail(email, context).violations.map((v) => v.rule);

const sentenceOf = (n) =>
  `${Array.from({ length: n }, (_, i) => `word${i}`).join(" ")}.`;

test("a clean email passes", () => {
  const result = validateEmail(CLEAN_EMAIL, CONTEXT);
  assert.deepEqual(result.violations, []);
  assert.equal(result.valid, true);
});

test("flags em dashes", () => {
  const email = CLEAN_EMAIL.replace("Raphie. We", "Raphie \u2014 we");
  assert.ok(rulesOf(email).includes("em_dash"));
});

test('flags "fantastic" in any case and form', () => {
  assert.ok(
    rulesOf(CLEAN_EMAIL.replace("a strong fit", "a Fantastic fit")).includes(
      "banned_word",
    ),
  );
  assert.ok(
    rulesOf(
      CLEAN_EMAIL.replace("a strong fit", "a fantastically good fit"),
    ).includes("banned_word"),
  );
});

test("flags Furthermore/Additionally only at the start of a sentence", () => {
  assert.ok(
    rulesOf(CLEAN_EMAIL.replace("We help", "Furthermore, we help")).includes(
      "banned_starter",
    ),
  );
  assert.ok(
    rulesOf(CLEAN_EMAIL.replace("We help", "Additionally we help")).includes(
      "banned_starter",
    ),
  );
  const midSentence = CLEAN_EMAIL.replace(
    "given its volume",
    "and furthermore has volume",
  );
  assert.equal(rulesOf(midSentence).includes("banned_starter"), false);
});

test("allows one exclamation mark but not two", () => {
  const one = CLEAN_EMAIL.replace("next week?", "next week!");
  assert.equal(rulesOf(one).includes("exclamation_limit"), false);
  const two = one.replace("Hi Jane,", "Hi Jane!");
  assert.ok(rulesOf(two).includes("exclamation_limit"));
});

test("flags consecutive sentences starting with the same word, case-insensitively", () => {
  assert.ok(
    rulesOf(CLEAN_EMAIL.replace("We help", "I'm helping")).includes(
      "repeated_starter",
    ),
  );
  assert.ok(
    rulesOf(CLEAN_EMAIL.replace("Would you", "RIVERLINE, would you")).includes(
      "repeated_starter",
    ),
  );
});

test("allows 30-word sentences and flags 31", () => {
  const withSentence = (n) =>
    CLEAN_EMAIL.replace("Best,", `${sentenceOf(n)}\n\nBest,`);
  assert.equal(rulesOf(withSentence(30)).includes("sentence_length"), false);
  assert.ok(rulesOf(withSentence(31)).includes("sentence_length"));
});

test("counts hyphenated compounds as one word", () => {
  assert.equal(countWords("A 15-minute, policy-aware call."), 4);
});

test("treats the greeting line as its own sentence", () => {
  assert.deepEqual(splitSentences("Hi Jane,\n\nHope you are well."), [
    "Hi Jane,",
    "Hope you are well.",
  ]);
});

test("does not split on known abbreviations", () => {
  assert.equal(
    splitSentences("Think of requests, e.g. KYC checks. Raphie helps.").length,
    2,
  );
  assert.equal(splitSentences("Is that useful? We can talk.").length, 2);
});

test("flags a missing recipient or company name", () => {
  assert.ok(
    rulesOf(CLEAN_EMAIL.replace("Hi Jane,", "Hi there,")).includes(
      "missing_recipient",
    ),
  );
  assert.ok(
    rulesOf(
      CLEAN_EMAIL.replace("Riverline Sportsbook looks", "Your team looks"),
    ).includes("missing_company"),
  );
});

test("accepts a possessive company name", () => {
  const email = CLEAN_EMAIL.replace(
    "Riverline Sportsbook looks like",
    "Riverline Sportsbook's volume makes it",
  );
  assert.equal(rulesOf(email).includes("missing_company"), false);
});

test("reference email #1 breaks the 30-word rule", () => {
  const longSentence = validateEmail(
    REFERENCE_EMAIL_1,
    CONTEXT,
  ).violations.find((v) => v.rule === "sentence_length");
  assert.ok(longSentence);
  assert.match(longSentence.message, /32 words/);
});

test("treats single line breaks inside a paragraph as soft wraps", () => {
  const wrapped =
    "We help teams automate\nverification and withdrawals. Raphie helps.";
  assert.equal(splitSentences(wrapped).length, 2);
});

test("flags a missing call to action", () => {
  const email = CLEAN_EMAIL.replace(
    "Would you be open to a 15-minute call next week?",
    "Thanks for reading.",
  );
  assert.ok(rulesOf(email).includes("missing_cta"));
});
