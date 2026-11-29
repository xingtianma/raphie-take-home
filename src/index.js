import { config, assertConfig } from './config.js';

async function main() {
  assertConfig();
  console.log(`Raphie email CLI ready (model: ${config.openaiModel})`);
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});