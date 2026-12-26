import type { AgentConfig } from '@mastra/core/agent';

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

export const POST = { channel: 'Instagram', text: 'Our winter sale starts Monday.' };

/** Asks to publish one post, then reports the tool result. It lets the tests run without a model key. */
export const scriptedModel = {
  specificationVersion: 'v3',
  provider: 'scripted',
  modelId: 'publishes-one-post',
  supportedUrls: {},
  doGenerate: async ({ prompt }: { readonly prompt: readonly { readonly role: string }[] }) => {
    const toolAnswered = prompt.some(({ role }) => role === 'tool');
    return {
      warnings: [],
      usage,
      finishReason: { unified: toolAnswered ? 'stop' : 'tool-calls', raw: undefined },
      content: toolAnswered
        ? [{ type: 'text', text: 'Finished.' }]
        : [{ type: 'tool-call', toolCallId: 'call_1', toolName: 'publish-post', input: JSON.stringify(POST) }],
    };
  },
} as unknown as AgentConfig['model'];
