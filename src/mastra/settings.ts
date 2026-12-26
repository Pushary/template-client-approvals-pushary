import { basename, dirname, resolve } from 'node:path';
import { z } from 'zod';

const blankAsMissing = (value: unknown) => (value === '' ? undefined : value);
const optional = <Schema extends z.ZodType>(schema: Schema) => z.preprocess(blankAsMissing, schema);

const settingsSchema = z.object({
  PUSHARY_API_KEY: optional(z.string().regex(/^\S+$/, 'Use the key without spaces or line breaks.').optional()),
  PUSHARY_BASE_URL: optional(z.url().optional()),
  APPROVER_IDS: optional(
    z
      .string()
      .default('demo-client')
      .transform(ids =>
        ids
          .split(',')
          .map(id => id.trim())
          .filter(Boolean),
      )
      .pipe(z.array(z.string()).min(1).max(10)),
  ),
  ANSWER_WINDOW_MINUTES: optional(z.coerce.number().int().min(1).max(1440).default(60)),
  SANDBOX_ANSWER: optional(z.enum(['approve', 'deny', 'no_answer']).optional()),
  MODEL: optional(z.string().default('openai/gpt-6-luna')),
  DATABASE_URL: optional(z.string().optional()),
  DATABASE_AUTH_TOKEN: optional(z.string().optional()),
});

export interface Settings {
  readonly pushary: { readonly apiKey?: string; readonly baseUrl?: string; readonly agentName: string };
  readonly approverIds: readonly string[];
  readonly answerWindowSeconds: number;
  readonly sandboxAnswer?: 'approve' | 'deny' | 'no_answer';
  readonly model: string;
  readonly database: { readonly url: string; readonly authToken?: string };
}

/** Mastra starts the server inside `.mastra`, which every build empties. Keep the database next to it. */
const localDatabaseUrl = (env: NodeJS.ProcessEnv) => {
  const start = resolve(env.MASTRA_PROJECT_ROOT ?? process.cwd());
  const project = basename(start) === '.mastra' ? dirname(start) : start;
  return `file:${resolve(project, 'client-approvals.db')}`;
};

export const readSettings = (env: NodeJS.ProcessEnv = process.env): Settings => {
  const parsed = settingsSchema.parse(env);
  return {
    pushary: { apiKey: parsed.PUSHARY_API_KEY, baseUrl: parsed.PUSHARY_BASE_URL, agentName: 'Social writer' },
    approverIds: parsed.APPROVER_IDS,
    answerWindowSeconds: parsed.ANSWER_WINDOW_MINUTES * 60,
    sandboxAnswer: parsed.SANDBOX_ANSWER,
    model: parsed.MODEL,
    database: { url: parsed.DATABASE_URL ?? localDatabaseUrl(env), authToken: parsed.DATABASE_AUTH_TOKEN },
  };
};
