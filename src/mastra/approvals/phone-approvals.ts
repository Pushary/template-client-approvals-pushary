import type { Agent } from '@mastra/core/agent';
import {
  checkPusharyAgentReviews,
  openPusharyAgentReviews,
  withdrawPusharyAgentReview,
  type PusharyAgentReview,
  type PusharySqlReviewStore,
} from '@pushary/mastra';
import type { Settings } from '../settings.ts';
import { postSchema, PUBLISH_POST } from '../tools/publish-post.ts';

/**
 * A yes counts for one version of the action. This demo never edits a draft, so the version is fixed.
 * In your app, return the draft's revision number from your database.
 */
const DRAFT_VERSION = '1';
const REVIEWS_PER_PASS = 100;

export type ApprovalEvent =
  | { readonly event: 'asked'; readonly approverId: string }
  | { readonly event: 'approved' | 'declined'; readonly approverId: string }
  | { readonly event: 'nobody-answered' | 'decided-elsewhere' }
  | { readonly event: 'needs-a-look'; readonly reason: string };

export interface PhoneApprovals {
  /**
   * Ask about every paused post, then continue the runs that have an answer. Safe to repeat.
   * When someone could not be asked or a question could not be closed, it finishes the rest and then throws.
   */
  run(): Promise<void>;
  /** Name the runs that stopped partway. The post may or may not be published, so a person has to check. */
  reportUnresolved(): Promise<void>;
}

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

const questionFor = (args: unknown) => {
  const { channel, text } = postSchema.parse(args);
  return `Publish this on ${channel}?\n\n${text}`;
};

export const createPhoneApprovals = (options: {
  readonly agent: Agent;
  readonly store: PusharySqlReviewStore;
  readonly settings: Settings;
  readonly report: (event: ApprovalEvent) => void;
}): PhoneApprovals => {
  const { agent, store, settings, report } = options;
  let lastChecked: string | undefined;

  const reportNeedsALook = ({ runId }: PusharyAgentReview, reason?: string | null) =>
    report({ event: 'needs-a-look', reason: `Run ${runId} stopped partway. ${reason ?? ''}`.trim() });

  const askApprovers = async (runId: string, toolCallId: string, args: unknown): Promise<readonly string[]> => {
    const alreadyAsked = (await store.listForCall(runId, toolCallId))
      .filter(review => review.actionVersion === DRAFT_VERSION)
      .map(review => review.externalId);
    const externalIds = settings.approverIds.filter(id => !alreadyAsked.includes(id));
    if (externalIds.length === 0) return [];
    const { reviews, notAsked } = await openPusharyAgentReviews(settings.pushary, {
      agent,
      agentId: agent.id,
      runId,
      toolCallId,
      externalIds,
      actionVersion: DRAFT_VERSION,
      store,
      question: questionFor(args),
      audience: 'end_user',
      expiresInSeconds: settings.answerWindowSeconds,
      sandboxOutcome: settings.sandboxAnswer,
    });
    for (const { externalId } of reviews) report({ event: 'asked', approverId: externalId });
    return notAsked.map(({ externalId, error }) => `${externalId}: ${reasonOf(error)}`);
  };

  const askAboutPausedPosts = async () => {
    const paused = new Set<string>();
    const problems: string[] = [];
    const { runs } = await agent.listSuspendedRuns();
    for (const { runId, toolCalls } of runs) {
      for (const { toolCallId, toolName, args, requiresApproval } of toolCalls) {
        if (!requiresApproval || !toolCallId || toolName !== PUBLISH_POST) continue;
        paused.add(`${runId}/${toolCallId}`);
        try {
          problems.push(...(await askApprovers(runId, toolCallId, args)));
        } catch (error) {
          problems.push(reasonOf(error));
        }
      }
    }
    return { paused, problems };
  };

  const closeQuestionsDecidedInStudio = async (
    waiting: readonly PusharyAgentReview[],
    paused: ReadonlySet<string>,
  ): Promise<readonly string[]> => {
    const problems: string[] = [];
    for (const review of waiting) {
      if (paused.has(`${review.runId}/${review.toolCallId}`)) continue;
      try {
        const { status } = await withdrawPusharyAgentReview(settings.pushary, { ...review, agent, store });
        if (status === 'stale') report({ event: 'decided-elsewhere' });
      } catch (error) {
        problems.push(`${review.externalId}: ${reasonOf(error)}`);
      }
    }
    return problems;
  };

  const continueAnsweredRuns = async (): Promise<readonly string[]> => {
    const problems: string[] = [];
    const { checked, next } = await checkPusharyAgentReviews(settings.pushary, {
      store,
      after: lastChecked,
      limit: REVIEWS_PER_PASS,
      agentFor: () => agent,
      currentActionVersion: async (_review: PusharyAgentReview) => DRAFT_VERSION,
    });
    lastChecked = next;
    for (const { review, outcome } of checked) {
      if (outcome.status === 'failed') problems.push(reasonOf(outcome.error));
      if (outcome.status === 'uncertain') reportNeedsALook(review, outcome.reason);
      if (outcome.status !== 'resumed') continue;
      if (outcome.answer.status !== 'answered') report({ event: 'nobody-answered' });
      else report({ event: outcome.answer.approved ? 'approved' : 'declined', approverId: review.externalId });
    }
    return problems;
  };

  return {
    async reportUnresolved() {
      for (const { review, reason } of await store.listUnresolved()) {
        reportNeedsALook(review, reason);
      }
    },
    async run() {
      // Read the waiting questions before the paused posts. A question that another server asks in between
      // is then left alone instead of looking like one that was decided in Studio.
      const waiting = await store.listPending({ after: lastChecked, limit: REVIEWS_PER_PASS });
      const { paused, problems } = await askAboutPausedPosts();
      const notClosed = await closeQuestionsDecidedInStudio(waiting, paused);
      const notContinued = await continueAnsweredRuns();
      if (problems.length > 0) throw new Error(`Could not ask everyone. ${problems.join(' ')}`);
      if (notClosed.length > 0) throw new Error(`Could not close every question. ${notClosed.join(' ')}`);
      if (notContinued.length > 0) throw new Error(`Could not apply every answer. ${notContinued.join(' ')}`);
    },
  };
};
