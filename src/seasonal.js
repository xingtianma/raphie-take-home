/**
 * Returns an optional seasonal note for warm-tone emails, or null.
 *
 * Computed in code rather than left to the model, which doesn't reliably know
 * today's date. Rules:
 * - US Thanksgiving: only when the company is known to operate in the US
 *   (regions are only populated at the high-confidence tier).
 * - Year-end: inclusive "happy holidays", never a specific religious holiday.
 * - New year: early January.
 */

const MS_PER_DAY = 86_400_000;

// Calendar-day number, immune to DST and time-of-day differences.
const dayNumber = (d) =>
  Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / MS_PER_DAY);

/** US Thanksgiving: the fourth Thursday of November. */
export function thanksgivingDate(year) {
  const firstOfNovember = new Date(year, 10, 1);
  const daysToFirstThursday = (4 - firstOfNovember.getDay() + 7) % 7;
  return new Date(year, 10, 1 + daysToFirstThursday + 21);
}

export function seasonalNote(date = new Date(), regions = []) {
  const month = date.getMonth();
  const day = date.getDate();

  if (regions.includes("US")) {
    const daysFromThanksgiving =
      dayNumber(date) - dayNumber(thanksgivingDate(date.getFullYear()));
    if (daysFromThanksgiving >= -4 && daysFromThanksgiving <= 0) {
      return "Thanksgiving is this week, so you may wish them a happy Thanksgiving.";
    }
    if (daysFromThanksgiving >= 1 && daysFromThanksgiving <= 4) {
      return "Thanksgiving was just a few days ago, so you may say you hope they had a good Thanksgiving.";
    }
  }

  if (month === 11 && day >= 15) {
    return 'It is the end-of-year holiday season, so you may wish them happy holidays. Say "happy holidays", not a specific religious holiday.';
  }
  if (month === 0 && day <= 10) {
    return "It is the start of the new year, so you may wish them a happy new year.";
  }
  return null;
}
