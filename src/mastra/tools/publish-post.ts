import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import type { PublishedPosts } from './published-posts.ts';

export const PUBLISH_POST = 'publish-post';

export const postSchema = z.object({
  channel: z.enum(['Instagram', 'LinkedIn']),
  text: z.string().trim().min(1).max(400).describe('The finished post, at most 400 characters.'),
});

/** `requireApproval` pauses the run before `execute`, so nothing is published without a yes. */
export const createPublishPostTool = (posts: PublishedPosts) =>
  createTool({
    id: PUBLISH_POST,
    description: 'Publish a finished post. The client is asked first and the run waits for their answer.',
    inputSchema: postSchema,
    outputSchema: z.object({ published: z.boolean() }),
    requireApproval: true,
    execute: async (post, context) => {
      const toolCallId = context.agent?.toolCallId;
      if (!toolCallId) throw new Error('Posts can only be published from an agent run.');
      await posts.publish({ ...post, toolCallId });
      return { published: true };
    },
  });
