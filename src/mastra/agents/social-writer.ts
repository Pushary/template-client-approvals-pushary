import { Agent, type AgentConfig } from '@mastra/core/agent';
import { Memory } from '@mastra/memory';
import { createPublishPostTool, PUBLISH_POST } from '../tools/publish-post.ts';
import type { PublishedPosts } from '../tools/published-posts.ts';

export const SOCIAL_WRITER = 'social-writer';

export const createSocialWriter = (model: AgentConfig['model'], posts: PublishedPosts) =>
  new Agent({
    id: SOCIAL_WRITER,
    name: 'Social writer',
    description: 'Writes a post and publishes it after the client approves it on their phone.',
    instructions: [
      'You write short social media posts for a client.',
      `When the user asks for a post, write it and call ${PUBLISH_POST} once with the finished text.`,
      'If the client declines or nobody answers, say so plainly. Do not call the tool again unless the user asks for a new version.',
    ].join('\n'),
    model,
    memory: new Memory(),
    tools: { [PUBLISH_POST]: createPublishPostTool(posts) },
  });
