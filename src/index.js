import { assertConfig } from "./config.js";
import { collectInputs } from "./cli.js";
import { fetchCompanyAnalysis } from "./companyAnalysis.js";
import { buildCompanyProfile } from "./companyProfile.js";
import { buildEmailPrompt } from "./promptBuilder.js";
import { createCompleter } from "./llm.js";
import { generateEmail } from "./emailGenerator.js";

const DIVIDER = "-".repeat(60);

async function main() {
  assertConfig();

  const verbose = process.argv.includes("--verbose");
  const showPrompt = process.argv.includes("--show-prompt");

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
  if (showPrompt) {
    console.log(
      `\n--- system prompt ---\n${prompt.system}\n\n--- user prompt ---\n${prompt.user}\n`,
    );
  }

  console.log("Writing email...");
  const result = await generateEmail({
    prompt,
    inputs,
    complete: createCompleter(),
    log,
  });

  console.log(`\n${DIVIDER}\n${result.email}\n${DIVIDER}`);

  if (result.valid) {
    const fixNote = result.fixedLocally ? ", with local fixes" : "";
    console.log(`Passed all checks (${result.attempts} attempt(s)${fixNote}).`);
  } else {
    console.log("Warning: this email still breaks the following rules:");
    result.violations.forEach((v) => console.log(`  - ${v.message}`));
    process.exitCode = 2;
  }
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
