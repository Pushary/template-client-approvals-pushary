import { connect } from '@pushary/mastra';
import { readSettings } from '../src/mastra/settings.ts';

const { pushary, approverIds } = readSettings();

for (const approverId of approverIds) {
  const { universalLink } = await connect(pushary, approverId);
  console.log(`\n${approverId}: open this link on their phone. It works once, so keep it private.\n${universalLink}`);
}
