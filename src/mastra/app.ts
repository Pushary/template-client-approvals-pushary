import { createClient } from '@libsql/client';
import type { AgentConfig } from '@mastra/core/agent';
import type { Config } from '@mastra/core/mastra';
import { LibSQLStore } from '@mastra/libsql';
import { PinoLogger } from '@mastra/loggers';
import { createPusharyLibsqlStore, requirePusharyLiveKey } from '@pushary/mastra';
import { createSocialWriter, SOCIAL_WRITER } from './agents/social-writer.ts';
import { createPhoneApprovals } from './approvals/phone-approvals.ts';
import { PhoneApprovalsWorker } from './approvals/worker.ts';
import type { Settings } from './settings.ts';
import { createPublishedPosts } from './tools/published-posts.ts';

/** Warnings go to stderr, because `mastra dev` can hide a log line that arrives together with its own start message. */
const warn = (message: string, ...details: object[]) => console.error(`[client-approvals] ${message}`, ...details);

export const createApp = (settings: Settings, model: AgentConfig['model'] = settings.model) => {
  const logger = new PinoLogger({ name: 'client-approvals', level: 'info' });
  const database = createClient(settings.database);
  const posts = createPublishedPosts(database);
  const store = createPusharyLibsqlStore(database);
  const agent = createSocialWriter(model, posts);
  const approvals = createPhoneApprovals({
    agent,
    store,
    settings,
    report: ({ event, ...details }) => (event === 'needs-a-look' ? warn(event, details) : logger.info(event, details)),
  });

  const setup = async () => {
    await posts.setup();
    await store.setup();
  };

  const prepare = async () => {
    await setup();
    if (!settings.pushary.apiKey) throw new Error('Set PUSHARY_API_KEY in .env to ask on a phone.');
    if (!settings.sandboxAnswer) await requirePusharyLiveKey(settings.pushary);
    await approvals.reportUnresolved();
  };

  const worker = new PhoneApprovalsWorker({
    prepare,
    pass: approvals.run,
    onFailure: error => warn(error instanceof Error ? error.message : String(error)),
  });

  const configuration = {
    agents: { [SOCIAL_WRITER]: agent },
    storage: new LibSQLStore({ id: 'client-approvals', ...settings.database }),
    logger,
    workers: [worker],
  } satisfies Config;

  return { configuration, agent, store, posts, approvals, setup, prepare, worker };
};
