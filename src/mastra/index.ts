import { resolve } from 'node:path';
import { Mastra } from '@mastra/core/mastra';
import { createApp } from './app.ts';
import { PHONE_APPROVALS_WORKER } from './approvals/worker.ts';
import { readSettings } from './settings.ts';

export const mastra = new Mastra(createApp(readSettings()).configuration);

const projectRoot = process.env.MASTRA_PROJECT_ROOT;
const isDevServer =
  process.env.MASTRA_DEV === 'true' &&
  projectRoot !== undefined &&
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === resolve(projectRoot, 'output/index.mjs');

if (isDevServer) await mastra.startWorkers(PHONE_APPROVALS_WORKER);
