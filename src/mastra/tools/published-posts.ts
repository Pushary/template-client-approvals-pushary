import type { Client } from '@libsql/client';

/** Stands in for your real channel. Replace `publish` with a call to Instagram, LinkedIn or your CMS. */
export interface PublishedPosts {
  setup(): Promise<void>;
  /** Publishing the same tool call twice publishes one post. */
  publish(post: { readonly toolCallId: string; readonly channel: string; readonly text: string }): Promise<void>;
  list(): Promise<readonly { readonly channel: string; readonly text: string }[]>;
}

export const createPublishedPosts = (database: Client): PublishedPosts => ({
  async setup() {
    await database.execute(
      'CREATE TABLE IF NOT EXISTS published_posts (tool_call_id TEXT PRIMARY KEY, channel TEXT NOT NULL, text TEXT NOT NULL)',
    );
  },
  async publish({ toolCallId, channel, text }) {
    await database.execute({
      sql: 'INSERT INTO published_posts VALUES (?, ?, ?) ON CONFLICT (tool_call_id) DO NOTHING',
      args: [toolCallId, channel, text],
    });
  },
  async list() {
    const { rows } = await database.execute('SELECT channel, text FROM published_posts');
    return rows.map(row => ({ channel: String(row.channel), text: String(row.text) }));
  },
});
