import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { Mastra } from '@mastra/core/mastra';
import { createApp } from '../src/mastra/app.ts';
import { PhoneApprovalsWorker } from '../src/mastra/approvals/worker.ts';
import { readSettings } from '../src/mastra/settings.ts';
import { startPusharyServer } from './pushary-server.ts';
import { POST, scriptedModel } from './scripted-model.ts';

let directory: string;
let pushary: Awaited<ReturnType<typeof startPusharyServer>>;

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), 'client-approvals-'));
  pushary = await startPusharyServer();
});
afterEach(async () => {
  await pushary.close();
  rmSync(directory, { recursive: true, force: true });
});

const startApp = async (env: Record<string, string> = {}) => {
  const settings = readSettings({
    PUSHARY_API_KEY: 'pk_test.sk_test',
    PUSHARY_BASE_URL: pushary.url,
    DATABASE_URL: `file:${join(directory, 'app.db')}`,
    ...env,
  });
  const app = createApp(settings, scriptedModel);
  const mastra = new Mastra({ ...app.configuration, logger: false });
  await app.setup();
  return { ...app, mastra };
};

const askForPost = async ({ agent }: Awaited<ReturnType<typeof startApp>>, thread = 'thread_1') => {
  const memory = { thread, resource: 'user_1' };
  const { finishReason } = await agent.generate('Write a post about our winter sale', { memory });
  assert.equal(finishReason, 'suspended');
};

test('a yes on the phone publishes the exact post the client saw, once', async () => {
  const app = await startApp();
  await askForPost(app);
  await app.approvals.run();
  await app.approvals.run();
  assert.equal(pushary.asked().length, 1);
  assert.equal(pushary.asked()[0]?.question, `Publish this on ${POST.channel}?\n\n${POST.text}`);
  assert.deepEqual(await app.posts.list(), []);
  pushary.answer('demo-client', 'yes');
  await app.approvals.run();
  await app.approvals.run();
  assert.deepEqual(await app.posts.list(), [POST]);
});

test('a no publishes nothing and ends the run', async () => {
  const app = await startApp();
  await askForPost(app);
  await app.approvals.run();
  pushary.answer('demo-client', 'no');
  await app.approvals.run();
  assert.deepEqual(await app.posts.list(), []);
  assert.deepEqual((await app.agent.listSuspendedRuns()).runs, []);
});

test('no answer publishes nothing', async () => {
  const app = await startApp();
  await askForPost(app);
  await app.approvals.run();
  pushary.expire('demo-client');
  await app.approvals.run();
  assert.deepEqual(await app.posts.list(), []);
  assert.deepEqual((await app.agent.listSuspendedRuns()).runs, []);
});

test('an answer that arrives while the server is down is applied after the restart', async () => {
  const first = await startApp();
  await askForPost(first);
  await first.approvals.run();
  await first.mastra.shutdown();
  pushary.answer('demo-client', 'yes');
  const second = await startApp();
  await second.approvals.run();
  assert.equal(pushary.asked().length, 1);
  assert.deepEqual(await second.posts.list(), [POST]);
});

test('with two approvers the first answer decides and the other question closes', async () => {
  const app = await startApp({ APPROVER_IDS: 'client, manager' });
  await askForPost(app);
  await app.approvals.run();
  pushary.answer('manager', 'yes');
  await app.approvals.run();
  assert.equal(pushary.statusFor('client'), 'cancelled');
  assert.deepEqual(await app.posts.list(), [POST]);
});

test('an approver who cannot be asked holds up nobody else, and is asked later', async () => {
  const app = await startApp({ APPROVER_IDS: 'client,manager' });
  await askForPost(app);
  pushary.refuse('client');
  await assert.rejects(app.approvals.run(), /Could not ask everyone. client: /);
  assert.deepEqual(
    pushary.asked().map(({ externalId }) => externalId),
    ['manager'],
  );
  pushary.accept('client');
  await app.approvals.run();
  assert.equal(pushary.statusFor('client'), 'pending');
  pushary.refuse('client');
  pushary.answer('manager', 'yes');
  await app.approvals.run();
  assert.deepEqual(await app.posts.list(), [POST]);
});

test('approving in Studio closes the question on the phone', async () => {
  const app = await startApp();
  await askForPost(app);
  await app.approvals.run();
  const { runs } = await app.agent.listSuspendedRuns();
  await app.agent.approveToolCallGenerate({ runId: runs[0]!.runId, toolCallId: 'call_1' });
  await app.approvals.run();
  assert.equal(pushary.statusFor('demo-client'), 'cancelled');
  assert.deepEqual(await app.posts.list(), [POST]);
});

test('a sandbox key asks nobody unless you choose its answer', async () => {
  await pushary.close();
  pushary = await startPusharyServer({ sandbox: true });
  const refused = await startApp();
  await askForPost(refused);
  await assert.rejects(refused.prepare(), /sandbox key/);

  const allowed = await startApp({ SANDBOX_ANSWER: 'deny' });
  await allowed.prepare();
  await allowed.approvals.run();
  assert.equal(pushary.asked()[0]?.sandboxOutcome, 'deny');
});

test('the local database is kept outside the folder that Mastra empties', () => {
  const urlFrom = (root: string) => readSettings({ MASTRA_PROJECT_ROOT: root }).database.url;
  assert.equal(urlFrom('/project/.mastra'), 'file:/project/client-approvals.db');
  assert.equal(urlFrom('/project'), 'file:/project/client-approvals.db');
});

test('the worker asks nobody while it is not ready', async () => {
  let passes = 0;
  let worker: PhoneApprovalsWorker | undefined;
  const failure = await new Promise(resolve => {
    worker = new PhoneApprovalsWorker({
      prepare: () => Promise.reject(new Error('not ready')),
      pass: async () => void (passes += 1),
      onFailure: resolve,
    });
    void worker.start();
  });
  await worker?.stop();
  assert.match(String(failure), /not ready/);
  assert.equal(passes, 0);
});

test('a no counts, also when a yes from someone else is read first', async () => {
  const app = await startApp({ APPROVER_IDS: 'client,manager' });
  await askForPost(app);
  await app.approvals.run();
  pushary.answer('manager', 'no');
  pushary.answer('client', 'yes');
  await app.approvals.run();
  assert.deepEqual(await app.posts.list(), []);
  assert.deepEqual((await app.agent.listSuspendedRuns()).runs, []);
});

test('a question that cannot be closed does not hold up the other posts', async () => {
  const app = await startApp();
  await askForPost(app);
  await app.approvals.run();
  const [first] = (await app.agent.listSuspendedRuns()).runs;
  assert.ok(first);
  await app.agent.declineToolCallGenerate({ runId: first.runId, toolCallId: 'call_1' });
  pushary.keepOpen('decision_1');
  await askForPost(app, 'thread_2');
  await assert.rejects(app.approvals.run(), /Could not close every question/);
  pushary.answerDecision('decision_2', 'yes');
  await assert.rejects(app.approvals.run(), /Could not close every question/);
  assert.deepEqual(await app.posts.list(), [POST]);
});

test('the worker asks by itself and stops when told to', async () => {
  const app = await startApp();
  await askForPost(app);
  await app.worker.start();
  await pushary.firstQuestion;
  await app.worker.stop();
  assert.equal(app.worker.isRunning, false);
});

test('a run that stopped partway is named on the error output, which mastra dev does not hide', async t => {
  const app = await startApp();
  await askForPost(app);
  await app.approvals.run();
  const [review] = await app.store.listPending({ limit: 1 });
  assert.ok(review);
  assert.equal(await app.store.claim(review.decisionId, review.runId), 'claimed');
  await app.store.finish(review.decisionId, 'uncertain', 'The server stopped.');
  const errorOutput = t.mock.method(console, 'error', () => {});
  await app.approvals.reportUnresolved();
  assert.deepEqual(errorOutput.mock.calls[0]?.arguments, [
    '[client-approvals] needs-a-look',
    { reason: `Run ${review.runId} stopped partway. The server stopped.` },
  ]);
});

test('a key with a line break is refused without repeating it', () => {
  const key = 'pk_test.sk_\ntest';
  assert.throws(
    () => readSettings({ PUSHARY_API_KEY: key }),
    (error: unknown) =>
      error instanceof Error && !error.message.includes('sk_') && error.message.includes('line breaks'),
  );
});
