/**
 * Client for the go-to-market helper endpoint.
 *
 * Reliability:
 * - Each attempt has its own timeout (responses can take several seconds), and the
 *   whole lookup has a hard time budget so the CLI never hangs on the helper.
 * - Retries only failures that are likely transient: timeouts, network errors,
 *   408/429/5xx. Uses exponential backoff with jitter, and honors Retry-After if sent.
 * - Never throws. On failure it returns { analysis: null }, and the email is written
 *   from the user's description alone.
 *
 * Data hygiene:
 * - The response is external data that ends up in the prompt, so it's normalized
 *   into a fixed shape. Unexpected fields are dropped, values are limited to short
 *   lowercase tokens, "unknown" becomes null, and confidence is clamped to 0-1.
 */

import { config } from "./config.js";

// Probing showed latencies of 3.4-13.7s, so each attempt gets 15s by default
const DEFAULTS = {
  timeoutMs: config.companyAnalysisTimeoutMs,
  totalBudgetMs: config.companyAnalysisBudgetMs,
  maxAttempts: 3,
  baseDelayMs: 400,
};

const RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
const RETRYABLE_ERROR_NAMES = new Set([
  "TimeoutError",
  "AbortError",
  "TypeError",
]);
const MAX_RETRY_AFTER_MS = 3000;
const TOKEN = /^[a-z0-9][a-z0-9_ -]{0,39}$/;
const MAX_LIST_ITEMS = 10;
const MISSING_VALUES = new Set(["unknown", "unavailable", "n/a", "none"]);

class HttpError extends Error {
  constructor(status, retryAfterMs) {
    super(`HTTP ${status}`);
    this.name = "HttpError";
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function isRetryable(err) {
  if (err instanceof HttpError) return RETRYABLE_STATUSES.has(err.status);
  // TimeoutError/AbortError come from the per-attempt timeout; fetch throws
  // TypeError on network failures. JSON parse errors (SyntaxError) aren't retried.
  return RETRYABLE_ERROR_NAMES.has(err?.name);
}

function describeError(err) {
  if (err?.name === "TimeoutError") return "timed out";
  return err?.message ?? String(err);
}

function backoffDelay(attempt, baseDelayMs) {
  // ~400-800ms after the first failure, ~800-1200ms after the second.
  return baseDelayMs * 2 ** (attempt - 1) + Math.random() * baseDelayMs;
}

function parseRetryAfter(header) {
  if (!header) return undefined;
  const seconds = Number(header);
  if (!Number.isFinite(seconds) || seconds < 0) return undefined;
  return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
}

async function requestOnce(fetchImpl, url, name, timeoutMs) {
  const response = await fetchImpl(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    const retryAfterMs = parseRetryAfter(response.headers.get("retry-after"));
    await response.body?.cancel().catch(() => {});
    throw new HttpError(response.status, retryAfterMs);
  }

  return response.json();
}

function toToken(value) {
  if (typeof value !== "string") return null;
  const token = value.trim().toLowerCase();
  if (MISSING_VALUES.has(token) || !TOKEN.test(token)) return null;
  return token;
}

function toRegion(value) {
  const token = toToken(value);
  return token ? token.toUpperCase() : null;
}

function toTokenList(value, transform = toToken) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(transform).filter(Boolean))].slice(
    0,
    MAX_LIST_ITEMS,
  );
}

export function normalizeAnalysis(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid response body");
  }

  const confidence = Number(raw.confidence);

  return {
    vertical: toToken(raw.vertical),
    companyType: toToken(raw.companyType),
    operatingRegions: toTokenList(raw.operatingRegions, toRegion),
    supportMotion: toToken(raw.supportMotion),
    kycAmlIntensity: toToken(raw.kycAmlIntensity),
    isCryptoRelated:
      typeof raw.isCryptoRelated === "boolean" ? raw.isCryptoRelated : null,
    // Not in the spec, but returned by the endpoint and highly useful for tailoring.
    likelyTicketDrivers: toTokenList(raw.likelyTicketDrivers),
    complianceThemes: toTokenList(raw.complianceThemes),
    confidence: Number.isFinite(confidence)
      ? Math.min(1, Math.max(0, confidence))
      : 0,
  };
}

/**
 * Looks up go-to-market hints for a company.
 * Returns { analysis, attempts, error }, where analysis is null on failure.
 * fetchImpl and sleep are injectable for tests; log receives debug messages.
 */
export async function fetchCompanyAnalysis(name, options = {}) {
  const {
    url = config.companyAnalysisUrl,
    fetchImpl = fetch,
    sleep = defaultSleep,
    log = () => {},
    timeoutMs = DEFAULTS.timeoutMs,
    totalBudgetMs = DEFAULTS.totalBudgetMs,
    maxAttempts = DEFAULTS.maxAttempts,
    baseDelayMs = DEFAULTS.baseDelayMs,
  } = options;

  const startedAt = Date.now();
  const remainingMs = () => totalBudgetMs - (Date.now() - startedAt);
  let attempts = 0;
  let lastError = null;

  while (attempts < maxAttempts && remainingMs() > 0) {
    attempts++;
    const attemptStartedAt = Date.now();
    try {
      const raw = await requestOnce(
        fetchImpl,
        url,
        name,
        Math.min(timeoutMs, remainingMs()),
      );
      const analysis = normalizeAnalysis(raw);
      log(
        `company analysis ok on attempt ${attempts} in ${Date.now() - attemptStartedAt}ms (confidence ${analysis.confidence.toFixed(2)})`,
      );
      return { analysis, attempts, error: null };
    } catch (err) {
      lastError = err;
      const willRetry = isRetryable(err) && attempts < maxAttempts;
      log(
        `company analysis attempt ${attempts} failed after ${Date.now() - attemptStartedAt}ms: ${describeError(err)}${willRetry ? ", retrying" : ""}`,
      );
      if (!willRetry) break;
      const delay = err.retryAfterMs ?? backoffDelay(attempts, baseDelayMs);
      await sleep(Math.max(0, Math.min(delay, remainingMs())));
    }
  }

  return {
    analysis: null,
    attempts,
    error: lastError ? describeError(lastError) : "time budget exhausted",
  };
}
