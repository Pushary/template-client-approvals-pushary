import { MastraWorker } from '@mastra/core/worker';

export const PHONE_APPROVALS_WORKER = 'phone-approvals';
const PAUSE_BETWEEN_PASSES_MS = 2_000;
const PAUSE_AFTER_A_FAILURE_MS = 30_000;

/**
 * Gets ready, then repeats one pass at a time until it is stopped. A failure is reported and tried again after a longer pause.
 * It pauses before the first pass too, because `mastra dev` hides whatever is logged together with its own start message.
 */
export class PhoneApprovalsWorker extends MastraWorker {
  readonly name = PHONE_APPROVALS_WORKER;
  private stopping?: AbortController;
  private loop?: Promise<void>;
  private readonly prepare: () => Promise<void>;
  private readonly pass: () => Promise<void>;
  private readonly onFailure: (error: unknown) => void;

  constructor(options: {
    readonly prepare: () => Promise<void>;
    readonly pass: () => Promise<void>;
    readonly onFailure: (error: unknown) => void;
  }) {
    super();
    this.prepare = options.prepare;
    this.pass = options.pass;
    this.onFailure = options.onFailure;
  }

  get isRunning(): boolean {
    return this.loop !== undefined;
  }

  async start(): Promise<void> {
    if (this.loop) return;
    const stopping = new AbortController();
    this.stopping = stopping;
    this.loop = this.repeat(stopping.signal).finally(() => {
      this.loop = undefined;
    });
  }

  async stop(): Promise<void> {
    this.stopping?.abort();
    await this.loop;
  }

  private async repeat(signal: AbortSignal): Promise<void> {
    let ready = false;
    while (true) {
      await pause(PAUSE_BETWEEN_PASSES_MS, signal);
      if (signal.aborted) return;
      try {
        if (!ready) await this.prepare();
        ready = true;
        await this.pass();
      } catch (error) {
        this.onFailure(error);
        await pause(PAUSE_AFTER_A_FAILURE_MS, signal);
      }
    }
  }
}

const pause = (milliseconds: number, signal: AbortSignal) =>
  new Promise<void>(resolve => {
    if (signal.aborted) return resolve();
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, milliseconds);
    signal.addEventListener('abort', finish);
  });
