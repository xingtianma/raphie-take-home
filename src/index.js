import { assertConfig } from "./config.js";
import { collectInputs } from "./cli.js";
import { fetchCompanyAnalysis } from "./companyAnalysis.js";
import { buildCompanyProfile } from "./companyProfile.js";
import { buildEmailPrompt } from "./promptBuilder.js";

async function main() {
  assertConfig();

  const verbose = process.argv.includes("--verbose");

  // Debug lines are buffered while the user is typing so they don't interrupt the prompts.
  const buffered = [];
  let buffering = true;
  const log = (msg) => {
    if (!verbose) return;
    if (buffering) buffered.push(msg);
    else console.log(`  [debug] ${msg}`);
  };

  let lookup;
  const inputs = await collectInputs({
    // Start the helper lookup as soon as we have the company name, so its
    // latency overlaps with the user typing the description and tone.
    // fetchCompanyAnalysis never throws, so this promise is safe to leave pending.
    onCompanyName: (name) => {
      lookup = fetchCompanyAnalysis(name, { log });
    },
  });

  console.log("\nLooking up company insights...");
  const { analysis, attempts, error } = await lookup;

  buffering = false;
  buffered.forEach((msg) => console.log(`  [debug] ${msg}`));

  if (!analysis) {
    console.log(
      `Company insights unavailable after ${attempts} attempt(s) (${error}). Continuing with the description only.`,
    );
  }

  const profile = buildCompanyProfile(inputs.description, analysis);
  profile.notes.forEach((note) => log(note));

  const prompt = buildEmailPrompt(inputs, profile);
  console.log(`\n--- user prompt ---\n${prompt.user}`);
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
