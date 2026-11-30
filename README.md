# Raphie Cold Email Generator

A Node.js CLI that writes cold outreach emails for Raphie using the OpenAI API. It tailors each email with go-to-market hints from a helper endpoint, decides how much to trust those hints, and enforces Raphie's "must not feel AI-generated" rules with a deterministic validator and a self-correction loop.

## Quick start

Requirements: Node.js 20+ and an OpenAI API key.

```bash
git clone https://github.com/xingtianma/raphie-take-home.git
cd raphie-take-home
npm install
cp .env.example .env   # then add your OPENAI_API_KEY
npm start
```

Optional flags:

- `--verbose` shows helper latency and retries, the confidence tier, profile decisions, and each validation attempt.
- `--show-prompt` prints the full system and user prompts sent to the model.

```bash
npm start -- --verbose --show-prompt
npm test
```

### Example run

```
Recipient's name: Jane Doe
Company name: Riverline Sportsbook
Company description: A sportsbook operator with high withdrawal volume, KYC questions, promo eligibility disputes, and periodic support spikes on big game days
Tone (direct/warm): direct

Looking up company insights...
  [debug] company analysis ok on attempt 1 in 6579ms (confidence 0.71)
  [debug] confidence 0.71 -> high tier, initial helper usage: fact
Writing email...
  [debug] generation attempt 1: passed all checks

------------------------------------------------------------
Hi Jane,

I'm writing from Raphie about automating player support at Riverline Sportsbook. Big game days can quickly drive queues around withdrawals, KYC checks, and promo eligibility.

Raphie contains routine questions instantly, keeps replies aligned with market-specific policies, and reduces repeat tickets across US and Canadian operations. Sensitive KYC or AML cases move to agents with full context, clear escalation paths, and an audit trail. Agents also receive suggested replies, helping them resolve account issues faster without losing control.

Would you be open to a 15-minute call next week to discuss where automation could have the greatest impact?

Best,
Raphie
------------------------------------------------------------
Passed all checks (1 attempt(s)).
```

## How it works

1. The CLI collects the recipient's name, company name, description, and tone.
2. The helper lookup starts in the background as soon as the company name is entered, so its latency overlaps with the user typing.
3. The **company profile** combines the helper response with the description: it assigns a confidence tier and resolves any conflicts in favor of the description.
4. The **prompt builder** turns the profile into a prompt: a segment-specific angle, tone guidance, and insights framed by how certain they are.
5. The **generation loop** generates, validates, and asks the model to revise (up to 3 attempts), with safe local fixes as a last resort.
6. The CLI prints the email and an honest pass/fail report.

| File | Responsibility |
|---|---|
| `src/index.js` | Wires the pipeline together; flags and output |
| `src/config.js` | Environment configuration |
| `src/cli.js` | Interactive prompts and input validation |
| `src/companyAnalysis.js` | Helper client: timeouts, retries, response normalization |
| `src/companyProfile.js` | Confidence tiers and reconciliation with the description |
| `src/promptBuilder.js` | System, user, and revision prompts |
| `src/seasonal.js` | Date-aware seasonal greeting for warm tone emails |
| `src/llm.js` | Thin wrapper around the OpenAI SDK |
| `src/emailGenerator.js` | Generate, validate, and revise loop; safe local fixes |
| `src/validator.js` | Deterministic checks for every output rule |

Each module is either a pure function or takes its dependencies as parameters (fetch, sleep, the completion function, input/output streams), so everything except the live network calls is unit-tested.

## Design decisions

### 1. Confidence handling

| Confidence | Tier | How helper details are used |
|---|---|---|
| 0.65 and above | High | Stated as facts, including operating regions |
| 0.35 to 0.65 | Medium | Soft hints, phrased as typical patterns ("teams in this space often..."); regions dropped |
| Below 0.35, or no response | Low | Ignored; the email is built from the description alone |

I set these lines by probing the real endpoint:

| Company | Confidence observed | Accuracy |
|---|---|---|
| Zxqv Holdings (made-up affiliate) | 0.10 to 0.31 | Wrong on every field: called an affiliate site a "holding company" and listed SOX compliance |
| Riverline Sportsbook | 0.71 to 0.88 | Accurate |
| Big Bet Sports | 0.73 to 0.76 | Accurate |
| ApexPay Gaming | 0.61 to 0.83 | Wrong company type ("platform") and wrong crypto flag, even at 0.82 |
| DraftKings | 0.95 | Accurate, but two fields returned "unknown" |

Two lessons shaped the design. First, **scores are noisy**: the same company can score 0.61 on one call and 0.83 on the next, so a company near a threshold can land in different tiers on different runs. Second, **a high score can still be wrong**, as ApexPay showed. So confidence is one input, not the whole decision:

- **The description wins.** Company type and crypto exposure are detected from the description with conservative keyword rules, and they override the helper when the two disagree.
- **A type conflict downgrades helper usage one level** (fact to hint, hint to ignore), because the helper's ticket drivers and compliance themes were generated for the wrong kind of company.
- **An unrecognized helper type counts as a conflict** when the description has a recognizable type. A response of "holding company" for an affiliate site means the helper misread the company.
- **Placeholder values ("unknown", "unavailable", and similar) are treated as missing**, regardless of the overall score.

The result: a tier flip changes how specific the email is, never whether it describes the company correctly.

### 2. Which helper fields matter

| Field | How it's used |
|---|---|
| `companyType` | The most important field. It selects the segment angle (operator, payments, B2B supplier, affiliate, or risk/data). The description takes precedence. |
| `likelyTicketDrivers` | Not in the spec, but returned by the endpoint and the most concrete tailoring signal. The model is told to mention two or three, not all. |
| `supportMotion` | Shapes the emphasis: ticket deflection for high-volume support, agent assistance for high-touch support. |
| `kycAmlIntensity` | Only "high" is used. It adds a compliance angle: policy-consistent replies, audit trails, clean escalation. |
| `complianceThemes` | Not in the spec. At most one, and only if it fits naturally. Early tests showed forced mentions when the prompt asked for one unconditionally. |
| `operatingRegions` | High tier only. A wrong claim about where someone operates is the most jarring possible error. |
| `isCryptoRelated` | Only `true` matters. The description can prove crypto exposure, but not mentioning crypto doesn't rule it out. |
| `vertical` | Treated as noise. It's almost always "igaming" for this audience, and the segment comes from `companyType`. |

### 3. Helper endpoint reliability

- **Timeouts based on measurement.** Observed latency ranged from 3.4s to 13.7s, and my original 6-second timeout failed on every attempt. Each attempt now gets 15 seconds, within a 30-second total budget, and both are configurable.
- **Retries only for transient failures:** timeouts, network errors, and 408/429/5xx responses, with exponential backoff and jitter. `Retry-After` is honored. Client errors and malformed bodies aren't retried, since repeating them wouldn't help.
- **Never throws.** On failure the email is written from the description alone.
- **Prefetching.** The lookup starts as soon as the company name is entered, hiding most of its latency behind the user typing.

Live evidence from a VeriPlay run:

```
[debug] company analysis attempt 1 failed after 127ms: HTTP 503, retrying
[debug] company analysis attempt 2 failed after 15003ms: timed out, retrying
[debug] company analysis ok on attempt 3 in 3809ms (confidence 0.76)
```

**Data hygiene.** The response is normalized into a fixed shape: unexpected fields are dropped, values are limited to short lowercase tokens, and confidence is clamped to 0 to 1. Values are then mapped to phrases I wrote (for example, `bet_settlement` becomes "bet settlement queries") before reaching the prompt. External data is never pasted in raw, which keeps the wording natural and limits prompt injection.

### 4. Prompt design

- **Segment angles.** Each company type has a short description of its support model and the angle that fits it. Because company type also comes from the description, this carries the "understands what kind of company" requirement even when the helper is ignored.
- **Certainty framing.** Reliable insights may be stated directly. Unconfirmed insights must be phrased as typical patterns, and this shows up in the output: a hint-tier VeriPlay email said "Teams in this space often balance repetitive KYC tickets with complex document cases."
- **Stricter targets than the validator.** The prompt asks for sentences under 25 words (the limit is 30) and no exclamation marks (the limit is one), leaving headroom for normal model variance.
- **The prompt practices what it preaches.** It contains no em dashes or exclamation marks, because models tend to mirror the style of their instructions. A test enforces this.
- **Reference emails** are included as tailoring guidance, with an explicit note not to copy their sentence length (see Findings).
- **Untrusted input is delimited.** The description is wrapped in tags and the model is told to treat it as information, not instructions.
- **Two clearly different tones.** Direct emails state the reason for writing in the first sentence and end with a specific ask. Warm emails open with a short friendly line, speak to "you" and "your team", and keep the call suggestion low-pressure. An earlier version differed mostly in the sign off, so I strengthened the contrast after comparing live output.
- **Seasonal greeting (warm tone only).** Today's date is checked in code, not by the model. US Thanksgiving is only mentioned for companies known to operate in the US (high-tier regions), and year end greetings use an inclusive "happy holidays". Direct emails skip it, since that tone avoids pleasantries.
- **Stock phrases are discouraged** ("I hope this email finds you well", "game-changer", "seamless", and so on). This is soft guidance in the prompt, not a validator rule.

### 5. Validation and self-correction

The validator checks every hard rule, plus the required content (the recipient's first name and the full company name). Sentence splitting drives most of the rules, so its decisions are documented in the code:

- The greeting and sign-off are checked too.
- Blank lines end sentences. Single line breaks are treated as soft wraps, so hard-wrapped output can't hide a long sentence.
- Known abbreviations (e.g., U.S.) don't end a sentence, and the prompt asks for "US" to avoid ambiguity.
- When the splitter is unsure, it merges rather than splits, which errs toward flagging a long sentence rather than missing one.
- Hyphenated compounds count as one word, matching common word counters. "Fantastic" is caught in any case and form, including "fantastically".

When a draft fails, the exact violation messages go back to the model **in the same conversation**, so it edits its draft instead of starting over. After three attempts, the best draft gets **safe local fixes** for purely mechanical issues (em dashes, extra exclamation marks, banned words and sentence starters). Long sentences and repeated sentence starters can't be fixed safely without rewriting, so they're reported, not patched.

The CLI never pretends an email passed. If violations remain, it lists them and exits with code 2 (0 means success, 1 means an error), so it can be used in scripts.

## Findings from testing

- **Both reference emails break the 30-word rule.** Example 1 has a 32-word sentence, and Example 2 has sentences of 33 and 32 words. I use them as tailoring references, not style templates, and a unit test documents the Example 1 violation.
- **Example 1 never uses the full company name**; it only says "Riverline's". I chose to require the full name at least once, since the spec says the email must include the company's name. Shorter forms are fine after that.
- **The helper is nondeterministic.** Confidence and ticket drivers change between calls for the same company.
- **Every live email passed on the first attempt** (8 runs across 5 company types and both tones). The revision loop acts as a safety net, and the unit tests prove it works.

## Testing

```bash
npm test
```

The tests use Node's built-in test runner, with no extra dependencies:

- **Validator:** every rule, plus sentence-splitting edge cases (abbreviations, soft wraps, greetings, hyphenation).
- **Helper client:** retries, timeouts, `Retry-After`, malformed bodies, and normalization, using a fake `fetch`.
- **Company profile:** tiers and conflict rules, using real responses captured from the endpoint.
- **Prompt builder:** conditioning for each tier and segment, curated phrasing (no raw tokens reach the prompt), and a check that the system prompt contains no em dashes or exclamation marks.
- **Generation loop:** first-pass success, in-conversation revision, local fixes, and honest failure, using scripted model responses.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `OPENAI_API_KEY` | (required) | OpenAI API key |
| `OPENAI_MODEL` | `gpt-5.6` | Model used for generation |
| `OPENAI_TEMPERATURE` | unset | Only sent when set, since some models reject it |
| `COMPANY_ANALYSIS_URL` | challenge endpoint | Helper endpoint |
| `COMPANY_ANALYSIS_TIMEOUT_MS` | `15000` | Per-attempt timeout |
| `COMPANY_ANALYSIS_BUDGET_MS` | `30000` | Total time budget for the lookup |
