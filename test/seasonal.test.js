import { test } from "node:test";
import assert from "node:assert/strict";
import { seasonalNote, thanksgivingDate } from "../src/seasonal.js";
import { buildEmailPrompt } from "../src/promptBuilder.js";
import { buildCompanyProfile } from "../src/companyProfile.js";

const sameDay = (a, b) => a.toDateString() === b.toDateString();

test("computes US Thanksgiving as the fourth Thursday of November", () => {
  assert.ok(sameDay(thanksgivingDate(2026), new Date(2026, 10, 26)));
  assert.ok(sameDay(thanksgivingDate(2027), new Date(2027, 10, 25)));
});

test("Thanksgiving notes only apply to US companies", () => {
  assert.match(
    seasonalNote(new Date(2026, 10, 24), ["US"]),
    /happy Thanksgiving/,
  );
  assert.match(
    seasonalNote(new Date(2026, 10, 26), ["US"]),
    /happy Thanksgiving/,
  );
  assert.match(
    seasonalNote(new Date(2026, 10, 29), ["US"]),
    /had a good Thanksgiving/,
  );
  assert.equal(seasonalNote(new Date(2026, 10, 29), ["UK"]), null);
  assert.equal(seasonalNote(new Date(2026, 10, 29), []), null);
});

test("year-end and new year notes apply to everyone", () => {
  assert.match(seasonalNote(new Date(2026, 11, 20), []), /happy holidays/);
  assert.match(seasonalNote(new Date(2027, 0, 5), []), /happy new year/);
});

test("no note outside holiday windows", () => {
  assert.equal(seasonalNote(new Date(2026, 6, 15), ["US"]), null);
});

test("seasonal notes only reach warm-tone prompts", () => {
  const profile = {
    ...buildCompanyProfile("A sportsbook operator", null),
    regions: ["US"],
  };
  const inputs = {
    recipientName: "Jane Doe",
    companyName: "Riverline Sportsbook",
    description: "A sportsbook operator",
  };
  const date = new Date(2026, 10, 29);

  assert.match(
    buildEmailPrompt({ ...inputs, tone: "warm" }, profile, { date }).user,
    /Seasonal touch/,
  );
  assert.doesNotMatch(
    buildEmailPrompt({ ...inputs, tone: "direct" }, profile, { date }).user,
    /Seasonal touch/,
  );
});
