import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildCompanyProfile,
  confidenceTier,
  detectCompanyType,
} from "../src/companyProfile.js";
import { normalizeAnalysis } from "../src/companyAnalysis.js";

// Real responses captured from the helper endpoint.
const RIVERLINE = {
  description:
    "A sportsbook operator with high withdrawal volume, KYC questions, promo eligibility disputes, and periodic support spikes on big game days",
  raw: {
    vertical: "igaming",
    companyType: "operator",
    operatingRegions: [],
    supportMotion: "high_volume",
    kycAmlIntensity: "high",
    isCryptoRelated: false,
    likelyTicketDrivers: [
      "withdrawals",
      "kyc",
      "account_access",
      "promos",
      "bet_settlement",
      "payment_issues",
    ],
    complianceThemes: [
      "responsible_gaming",
      "pii",
      "aml",
      "geo_restrictions",
      "auditability",
      "age_verification",
    ],
    confidence: 0.8777932382582019,
  },
};

const APEXPAY = {
  description:
    "A payments provider for iGaming operators that supports card, ACH, and crypto on-ramps, and handles a high volume of payout status and fraud review tickets from operators and end users",
  raw: {
    vertical: "igaming",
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
      "deposit_issues",
      "bonus_disputes",
    ],
    complianceThemes: [
      "aml",
      "kyc",
      "responsible_gaming",
      "pii",
      "auditability",
      "age_verification",
    ],
    confidence: 0.818785753899558,
  },
};

const ZXQV = {
  description:
    "A small affiliate site that reviews online casinos and earns revenue share from operator partners",
  raw: {
    vertical: "holding company",
    companyType: "holding company",
    operatingRegions: [],
    supportMotion: "white_glove",
    kycAmlIntensity: "medium",
    isCryptoRelated: false,
    likelyTicketDrivers: ["account_access", "reporting", "compliance"],
    complianceThemes: ["auditability", "sox", "governance"],
    confidence: 0.10266970119242369,
  },
};

const profileFor = ({ description, raw }, overrides = {}) =>
  buildCompanyProfile(description, normalizeAnalysis({ ...raw, ...overrides }));

test("high confidence and agreement: helper details are used as facts", () => {
  const profile = profileFor(RIVERLINE);
  assert.equal(profile.tier, "high");
  assert.equal(profile.usage, "fact");
  assert.equal(profile.companyType, "operator");
  assert.ok(profile.ticketDrivers.includes("bet_settlement"));
});

test("high confidence but type conflict: description wins and helper drops to hints", () => {
  const profile = profileFor(APEXPAY);
  assert.equal(profile.tier, "high");
  assert.equal(profile.usage, "hint");
  assert.equal(profile.companyType, "payments");
  assert.equal(profile.companyTypeSource, "description");
  assert.equal(profile.isCryptoRelated, true);
  assert.deepEqual(profile.regions, []);
  assert.ok(profile.ticketDrivers.length <= 4);
});

test("medium confidence with a type conflict: helper is ignored", () => {
  const profile = profileFor(APEXPAY, { confidence: 0.5 });
  assert.equal(profile.tier, "medium");
  assert.equal(profile.usage, "ignore");
  assert.deepEqual(profile.ticketDrivers, []);
});

test("low confidence: helper is ignored, type comes from the description", () => {
  const profile = profileFor(ZXQV);
  assert.equal(profile.tier, "low");
  assert.equal(profile.usage, "ignore");
  assert.equal(profile.companyType, "affiliate");
  assert.equal(profile.supportMotion, null);
  assert.deepEqual(profile.complianceThemes, []);
});

test("no helper response: description only", () => {
  const profile = buildCompanyProfile(RIVERLINE.description, null);
  assert.equal(profile.tier, "none");
  assert.equal(profile.usage, "ignore");
  assert.equal(profile.companyType, "operator");
  assert.equal(profile.confidence, null);
});

test("helper types we do not tailor for are ignored", () => {
  const profile = profileFor(
    { description: "A company that sells things", raw: ZXQV.raw },
    { confidence: 0.9 },
  );
  assert.equal(profile.usage, "fact");
  assert.equal(profile.companyType, null);
});

test("tier thresholds", () => {
  assert.equal(confidenceTier({ confidence: 0.65 }), "high");
  assert.equal(confidenceTier({ confidence: 0.6499 }), "medium");
  assert.equal(confidenceTier({ confidence: 0.35 }), "medium");
  assert.equal(confidenceTier({ confidence: 0.3499 }), "low");
  assert.equal(confidenceTier(null), "none");
});

test("detects company type from the description", () => {
  assert.equal(detectCompanyType(RIVERLINE.description), "operator");
  assert.equal(detectCompanyType(APEXPAY.description), "payments");
  assert.equal(detectCompanyType(ZXQV.description), "affiliate");
  assert.equal(
    detectCompanyType("A B2B casino game aggregator"),
    "b2b_supplier",
  );
  assert.equal(
    detectCompanyType("A KYC provider for sportsbooks"),
    "risk_data",
  );
  assert.equal(detectCompanyType("A company that sells things"), null);
});

test("an unrecognized helper type counts as a conflict when the description has a type", () => {
  const profile = profileFor(ZXQV, { confidence: 0.4 });
  assert.equal(profile.tier, "medium");
  assert.equal(profile.usage, "ignore");
});

test("a placeholder helper type does not count as a conflict", () => {
  const profile = profileFor(RIVERLINE, { companyType: "unavailable" });
  assert.equal(profile.usage, "fact");
  assert.equal(profile.companyType, "operator");
});
