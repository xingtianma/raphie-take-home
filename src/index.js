import { assertConfig } from './config.js';
import { collectInputs } from './cli.js';

async function main() {
  // Fail fast on missing config before the user types anything.
  assertConfig();

  const inputs = await collectInputs();

  console.log('\nCollected input:');
  console.log(JSON.stringify(inputs, null, 2));
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});