import * as readline from "node:readline/promises";
import { stdin, stdout } from "node:process";

// using a map instead of a plain object, so inputs like "toString" can't match
// inherited object.prototype keys
const TONES = new Map([
  ["direct", "direct"],
  ["d", "direct"],
  ["warm", "warm"],
  ["w", "warm"],
]);

// limits large enough for most scenarios, but not unlimited to prevent token waste
const LIMITS = {
  recipientName: 100,
  companyName: 100,
  description: 600,
};

function normalize(value) {
  return value.replace(/\s+/g, " ").trim();
}

// makes sure a valid answer is given
async function askRequired(rl, say, label, maxLength) {
  while (true) {
    const answer = normalize(await rl.question(`${label}: `));
    if (!answer) {
      say(`  ${label} is required.`);
      continue;
    }
    if (answer.length > maxLength) {
      say(
        `  Please keep this under ${maxLength} characters (got ${answer.length}).`,
      );
      continue;
    }
    return answer;
  }
}

async function askTone(rl, say) {
  while (true) {
    const answer = normalize(
      await rl.question("Tone (direct/warm): "),
    ).toLowerCase();
    if (TONES.has(answer)) return TONES.get(answer);
    say('  Please enter "direct" or "warm" (or d/w).');
  }
}

/**
 * Prompts the user for the email inputs.
 * input/output are injectable so this can be tested without a real terminal.
 */
export async function collectInputs({
  input = stdin,
  output = stdout,
  onCompanyName,
} = {}) {
  const rl = readline.createInterface({ input, output });
  const say = (msg) => output.write(`${msg}\n`);

  rl.on("SIGINT", () => {
    say("\nCancelled.");
    rl.close();
    process.exit(130);
  });

  try {
    say("Raphie cold email generator\n");

    const recipientName = await askRequired(
      rl,
      say,
      "Recipient's name",
      LIMITS.recipientName,
    );
    const companyName = await askRequired(
      rl,
      say,
      "Company name",
      LIMITS.companyName,
    );
    onCompanyName?.(companyName);
    const description = await askRequired(
      rl,
      say,
      "Company description",
      LIMITS.description,
    );
    const tone = await askTone(rl, say);

    return { recipientName, companyName, description, tone };
  } finally {
    rl.close();
  }
}
