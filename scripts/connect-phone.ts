import { connect } from '@pushary/mastra';
import { readSettings } from '../src/mastra/settings.ts';

const { pushary, approverIds } = readSettings();

try {
  if (!pushary.apiKey) throw new Error('Set PUSHARY_API_KEY in .env first.');
  for (const approverId of approverIds) {
    const { universalLink } = await connect(pushary, approverId);
    console.log(`\n${approverId}: open this link on their phone. It works once, so keep it private.\n${universalLink}`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
