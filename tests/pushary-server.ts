import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

interface Decision {
  readonly decisionId: string;
  readonly externalId: string;
  readonly question: string;
  readonly idempotencyKey: string;
  readonly [field: string]: unknown;
  status: 'pending' | 'answered' | 'expired' | 'cancelled';
  value: string | null;
}

/** A local copy of the few Pushary endpoints this template calls. The tests answer in place of a person. */
export const startPusharyServer = async ({ sandbox = false } = {}) => {
  const decisions = new Map<string, Decision>();
  const refused = new Set<string>();
  const keptOpen = new Set<string>();
  let created = 0;
  let announceFirstQuestion = () => {};
  const firstQuestion = new Promise<void>(resolve => (announceFirstQuestion = resolve));
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const reply = (body: unknown, status = 200) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    const name = request.url?.split('?')[0]?.split('/').at(-1) ?? '';
    if (name === 'identity') return reply({ sandbox });
    if (request.method === 'POST') {
      const body = JSON.parse(Buffer.concat(chunks).toString());
      if (refused.has(body.externalId)) return reply({ error: 'Not allowed' }, 403);
      const existing = [...decisions.values()].find(({ idempotencyKey }) => idempotencyKey === body.idempotencyKey);
      if (existing) return reply(existing);
      const decisionId = `decision_${(created += 1)}`;
      decisions.set(decisionId, { ...body, decisionId, status: 'pending', value: null, options: null });
      announceFirstQuestion();
      return reply(decisions.get(decisionId));
    }
    const decision = decisions.get(name);
    if (!decision) return reply({ error: 'not found' }, 404);
    if (request.method === 'DELETE') {
      const cancelled = decision.status === 'pending' && !keptOpen.has(name);
      if (cancelled) decision.status = 'cancelled';
      return reply({ decisionId: name, cancelled, status: decision.status });
    }
    return reply({ ...decision, answered: decision.status === 'answered' });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));

  const askedPerson = (externalId: string) => {
    const decision = [...decisions.values()].find(item => item.externalId === externalId);
    if (!decision) throw new Error(`${externalId} was not asked`);
    return decision;
  };
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    firstQuestion,
    asked: () => [...decisions.values()],
    statusFor: (externalId: string) => askedPerson(externalId).status,
    answer: (externalId: string, value: 'yes' | 'no') =>
      Object.assign(askedPerson(externalId), { status: 'answered', value }),
    keepOpen: (decisionId: string) => keptOpen.add(decisionId),
    answerDecision: (decisionId: string, value: 'yes' | 'no') =>
      Object.assign(decisions.get(decisionId) ?? {}, { status: 'answered', value }),
    refuse: (externalId: string) => refused.add(externalId),
    accept: (externalId: string) => refused.delete(externalId),
    expire: (externalId: string) => Object.assign(askedPerson(externalId), { status: 'expired' }),
    close: () => new Promise(resolve => server.close(resolve)),
  };
};
