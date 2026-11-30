import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildEmailPrompt,
  buildRevisionMessage,
  SYSTEM_PROMPT,
} from "../src/promptBuilder.js";
import { buildCompanyProfile } from "../src/companyProfile.js";
import { normalizeAnalysis } from "../src/companyAnalysis.js";

const OPERATOR_RAW = {
  companyType: "operator",
  operatingRegions: ["US", "CA"],
  supportMotion: "high_volume",
  kycAmlIntensity: "high",
  isCryptoRelated: false,
  likelyTicketDrivers: ["withdrawals", "kyc", "bet_settlement"],
  complianceThemes: ["responsible_gaming", "geolocation"],
  confidence: 0.88,
};

const APEXPAY_RAW = {
  companyType: "platform",
  operatingRegions: ["US", "EU", "LATAM"],
  supportMotion: "high_volume",
  kycAmlIntensity: "high",
  isCryptoRelated: false,
  likelyTicketDrivers: [
    "withdrawals",
    "kyc",
    "payment_failures",
    "account_verification",
  ],
  complianceThemes: ["aml", "kyc", "responsible_gaming"],
  confidence: 0.82,
};

const ZXQV_RAW = {
  companyType: "holding company",
  supportMotion: "white_glove",
  likelyTicketDrivers: ["account_access", "reporting"],
  complianceThemes: ["sox", "governance"],
  confidence: 0.1,
};

const OPERATOR_INPUTS = {
  recipientName: "Jane Doe",
  companyName: "Riverline Sportsbook",
  description:
    "A sportsbook operator with high withdrawal volume and KYC questions",
  tone: "direct",
};

const APEXPAY_INPUTS = {
  recipientName: "Jane Doe",
  companyName: "ApexPay Gaming",
  description:
    "A payments provider for iGaming operators that supports card, ACH, and crypto on-ramps",
  tone: "warm",
};

const ZXQV_INPUTS = {
  recipientName: "Sam Lee",
  companyName: "Zxqv Holdings",
  description: "A small affiliate site that reviews online casinos",
  tone: "warm",
};

const promptFor = (inputs, raw) =>
  buildEmailPrompt(
    inputs,
    buildCompanyProfile(
      inputs.description,
      raw ? normalizeAnalysis(raw) : null,
    ),
  );

test("includes first name, full company name, and the delimited description", () => {
  const { user } = promptFor(OPERATOR_INPUTS, OPERATOR_RAW);
  assert.match(user, /greet them as "Jane"/);
  assert.match(user, /Company name: Riverline Sportsbook/);
  assert.match(user, /<company_description>\nA sportsbook operator/);
});

test("tone controls the sign-off", () => {
  assert.match(
    promptFor(OPERATOR_INPUTS, OPERATOR_RAW).user,
    /Sign-off: "Best,"/,
  );
  assert.match(
    promptFor(APEXPAY_INPUTS, APEXPAY_RAW).user,
    /Sign-off: "Warm regards,"/,
  );
});

test("reliable insights include regions and curated phrasing", () => {
  const { user } = promptFor(OPERATOR_INPUTS, OPERATOR_RAW);
  assert.match(user, /Company insights \(reliable\)/);
  assert.match(user, /Operates in the US and Canada/);
  assert.match(user, /bet settlement queries/);
  assert.match(user, /Company type: a B2C operator/);
});

test("unconfirmed insights are softened and drop regions, crypto comes from the description", () => {
  const { user } = promptFor(APEXPAY_INPUTS, APEXPAY_RAW);
  assert.match(user, /Company insights \(unconfirmed\)/);
  assert.doesNotMatch(user, /Latin America/);
  assert.match(user, /crypto exposure/);
  assert.match(user, /Company type: a payments provider/);
});

test("ignored insights leave no trace of helper data", () => {
  const { user } = promptFor(ZXQV_INPUTS, ZXQV_RAW);
  assert.doesNotMatch(user, /Company insights/);
  assert.doesNotMatch(user, /sox|governance|white glove/i);
  assert.match(user, /Company type: an affiliate or review business/);
});

test("unknown company type falls back to a generic angle", () => {
  const inputs = {
    ...OPERATOR_INPUTS,
    description: "A company that sells things",
  };
  assert.match(
    promptFor(inputs, null).user,
    /Company type: a company in the iGaming and sports betting ecosystem/,
  );
});

test("no raw snake_case tokens reach the prompt", () => {
  for (const [inputs, raw] of [
    [OPERATOR_INPUTS, OPERATOR_RAW],
    [APEXPAY_INPUTS, APEXPAY_RAW],
  ]) {
    // Strip our own delimiter tags, which intentionally use an underscore.
    const user = promptFor(inputs, raw).user.replace(
      /<\/?company_description>/g,
      "",
    );
    assert.doesNotMatch(user, /\b[a-z]+_[a-z_]+\b/);
  }
});

test("the system prompt contains no em dashes or exclamation marks", () => {
  assert.equal(SYSTEM_PROMPT.includes("\u2014"), false);
  assert.equal(SYSTEM_PROMPT.includes("!"), false);
});

test("revision message lists every violation", () => {
  const message = buildRevisionMessage([
    { rule: "em_dash", message: 'Contains an em dash: "x"' },
    { rule: "sentence_length", message: 'Sentence has 34 words (max 30): "y"' },
  ]);
  assert.match(message, /- Contains an em dash/);
  assert.match(message, /- Sentence has 34 words/);
});
