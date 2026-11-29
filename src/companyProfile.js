/**
 * Combines the helper response and the user's description into a "company profile"
 * that tells the prompt builder what it may say, and how confidently.
 *
 * Confidence tiers (thresholds chosen from probing real responses):
 * - high (>= 0.65): helper details may be stated as facts.
 * - medium (0.35 to 0.65): helper details become soft hints ("teams like yours often...").
 *   Regions are dropped, since a wrong claim about where someone operates is jarring.
 * - low (< 0.35) or no response: helper details are ignored entirely.
 *
 * Evidence: the unknown "Zxqv Holdings" scored 0.10 to 0.31 and was wrong on every field
 * (it called an affiliate site a holding company). Known operators scored 0.72 to 0.95 (as of writing this)
 * and were accurate.
 *
 * Scores vary a lot between calls for the same company (ApexPay Gaming ranged from
 * 0.61 to 0.83), so a company near a threshold can land in different tiers on
 * different runs. The design absorbs this: company type comes from the description
 * whenever it's detectable, and helper details only add nuance on top. A tier flip
 * changes how specific the email is, not whether it's correct.
 * 
 * The user's description always wins:
 * - A helper type we don't recognize also counts as a conflict when the description
 *   has a recognizable type, since it means the helper misread the company.
 * - Company type and crypto exposure are detected from the description with
 *   conservative keyword rules. Where they contradict the helper, the description wins.
 * - A company-type contradiction also downgrades helper usage one level
 *   (fact -> hint -> ignore), because the helper's other fields (ticket drivers,
 *   compliance themes) were generated for the wrong kind of company.
 *   Evidence: ApexPay Gaming scored 0.82 but was typed "platform" and non-crypto,
 *   despite being described as a payments provider with crypto on-ramps.
 */

export const CONFIDENCE_THRESHOLDS = { high: 0.65, low: 0.35 };

const MAX_HINT_DRIVERS = 4;
const MAX_HINT_THEMES = 3;

const USAGE_BY_TIER = {
  high: "fact",
  medium: "hint",
  low: "ignore",
  none: "ignore",
};
const DOWNGRADE = { fact: "hint", hint: "ignore", ignore: "ignore" };

// Maps the helper's free-form companyType onto the segments we tailor emails for.
const HELPER_TYPE_ALIASES = new Map([
  ["operator", "operator"],
  ["sportsbook", "operator"],
  ["casino", "operator"],
  ["platform", "b2b_supplier"],
  ["supplier", "b2b_supplier"],
  ["b2b", "b2b_supplier"],
  ["b2b_supplier", "b2b_supplier"],
  ["aggregator", "b2b_supplier"],
  ["game_studio", "b2b_supplier"],
  ["affiliate", "affiliate"],
  ["payments", "payments"],
  ["payment_provider", "payments"],
  ["psp", "payments"],
  ["risk", "risk_data"],
  ["data", "risk_data"],
  ["compliance", "risk_data"],
  ["kyc", "risk_data"],
  ["fraud", "risk_data"],
  ["vendor", "b2b_supplier"],
]);

// Order matters: specific segments are checked before "operator", because
// descriptions of suppliers often mention the operators they serve.
const DESCRIPTION_TYPE_PATTERNS = [
  [
    "affiliate",
    /\baffiliate (site|network|marketing|business|company|publisher|platform)\b|\b(review|comparison) (site|platform)\b/i,
  ],
  [
    "payments",
    /\bpayments? (provider|processor|platform|company|gateway)\b|\bpsp\b|\bpayment service provider\b/i,
  ],
  [
    "risk_data",
    /\b(kyc|aml|fraud|identity|risk|compliance|data|odds) (provider|vendor|platform|solution|company|feed)s?\b/i,
  ],
  [
    "b2b_supplier",
    /\bb2b\b|\bsuppliers?\b|\bplatform provider\b|\bgame (studio|provider)\b|\baggregator\b|\bwhite[- ]label\b/i,
  ],
  [
    "operator",
    /\boperator\b|\bsportsbook\b|\bonline casino\b|\bcasino brand\b/i,
  ],
];

const CRYPTO_PATTERN =
  /\bcrypto|\bbitcoin\b|\bstablecoins?\b|\bweb3\b|\bblockchain\b|\bon-?ramps?\b/i;

export function confidenceTier(analysis) {
  if (!analysis) return "none";
  if (analysis.confidence >= CONFIDENCE_THRESHOLDS.high) return "high";
  if (analysis.confidence >= CONFIDENCE_THRESHOLDS.low) return "medium";
  return "low";
}

export function detectCompanyType(description) {
  const match = DESCRIPTION_TYPE_PATTERNS.find(([, pattern]) =>
    pattern.test(description),
  );
  return match ? match[0] : null;
}

function canonicalHelperType(value) {
  if (!value) return null;
  return HELPER_TYPE_ALIASES.get(value.replace(/[\s-]+/g, "_")) ?? null;
}

export function buildCompanyProfile(description, analysis) {
  const notes = [];
  const tier = confidenceTier(analysis);
  let usage = USAGE_BY_TIER[tier];

  notes.push(
    analysis
      ? `confidence ${analysis.confidence.toFixed(2)} -> ${tier} tier, initial helper usage: ${usage}`
      : "no helper response, using the description only",
  );

  const descriptionType = detectCompanyType(description);
  const helperType = canonicalHelperType(analysis?.companyType);

  if (analysis?.companyType && !helperType) {
    notes.push(
      `helper type "${analysis.companyType}" isn't a segment we tailor for, ignoring it`,
    );
  }

  // An unrecognized helper type also counts as disagreement when the description has a type.
  const typeConflict = Boolean(
    descriptionType && analysis?.companyType && helperType !== descriptionType,
  );
  if (usage !== "ignore" && typeConflict) {
    const downgraded = DOWNGRADE[usage];
    notes.push(
      `type conflict: helper says ${helperType ?? `"${analysis.companyType}"`}, description says ${descriptionType}; trusting the description, helper usage ${usage} -> ${downgraded}`,
    );
    usage = downgraded;
  }

  let companyType = null;
  let companyTypeSource = null;
  if (descriptionType) {
    companyType = descriptionType;
    companyTypeSource = "description";
  } else if (helperType && usage !== "ignore") {
    companyType = helperType;
    companyTypeSource = "helper";
  }

  const mentionsCrypto = CRYPTO_PATTERN.test(description);
  if (
    mentionsCrypto &&
    analysis?.isCryptoRelated === false &&
    usage !== "ignore"
  ) {
    notes.push(
      "description mentions crypto but helper says non-crypto; trusting the description",
    );
  }
  // The description can prove crypto exposure, but not mentioning crypto doesn't rule it out.
  const isCryptoRelated = mentionsCrypto
    ? true
    : usage === "fact"
      ? analysis.isCryptoRelated
      : null;

  const details = {
    regions: [],
    supportMotion: null,
    kycAmlIntensity: null,
    ticketDrivers: [],
    complianceThemes: [],
  };

  if (usage === "fact") {
    Object.assign(details, {
      regions: analysis.operatingRegions,
      supportMotion: analysis.supportMotion,
      kycAmlIntensity: analysis.kycAmlIntensity,
      ticketDrivers: analysis.likelyTicketDrivers,
      complianceThemes: analysis.complianceThemes,
    });
  } else if (usage === "hint") {
    Object.assign(details, {
      supportMotion: analysis.supportMotion,
      kycAmlIntensity: analysis.kycAmlIntensity,
      ticketDrivers: analysis.likelyTicketDrivers.slice(0, MAX_HINT_DRIVERS),
      complianceThemes: analysis.complianceThemes.slice(0, MAX_HINT_THEMES),
    });
  }

  return {
    tier,
    confidence: analysis?.confidence ?? null,
    usage,
    companyType,
    companyTypeSource,
    isCryptoRelated,
    ...details,
    notes,
  };
}
