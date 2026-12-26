# Client Approvals with Pushary

How does a client approve what an agent wants to publish, when that client never opens your app? In this template a Mastra agent writes a social media post and stops. Your client gets the post as a question on their phone and taps **Approve** or **Deny**. The post is published only after a yes.

## Why we built this

The person who has to say yes is often a client who has no login to your tools. Their phone reaches them. The template handles what makes this hard in practice: the server can restart while the question is open, two people can answer at once, and a no is not the same as no answer.

## Prerequisites

- Node.js 22.22 or later, or 24.11 or later.
- **[OpenAI API key](https://platform.openai.com/api-keys)** for `OPENAI_API_KEY`. Set `MODEL` to use another provider that Mastra supports, together with that provider's key.
- **[Pushary](https://pushary.com/sign-up?from=agent&plan=partner&utm_source=github&utm_medium=template&utm_campaign=template-client-approvals&utm_content=prerequisites) API key** for `PUSHARY_API_KEY`. Asking real people needs a Partner plan, from $99 a month, with a trial. To look around first, use a [sandbox key](https://pushary.com/docs/agents/embed-testing?utm_source=github&utm_medium=template&utm_campaign=template-client-approvals&utm_content=sandbox#api-sandbox) and set `SANDBOX_ANSWER`. A sandbox key asks nobody and answers by itself. It needs any paid Pushary plan or its trial.
- A phone with the free Pushary app. The person who approves needs no Pushary account and pays nothing.

You need no public address or tunnel. The server asks Pushary for answers, so it also works on your laptop.

## Quickstart 🚀

1. **Clone the template**
   - Run `git clone https://github.com/Pushary/template-client-approvals-pushary.git`.
   - Run `cd template-client-approvals-pushary` and `npm install`.
2. **Add your keys**
   - Run `cp .env.example .env` and fill in `OPENAI_API_KEY` and `PUSHARY_API_KEY`.
3. **Connect a phone**
   - Run `npm run connect` and open the printed link on the phone that will approve. The link works once. Skip this step with a sandbox key.
4. **Approve a post**
   - Run `npm run dev` and open [Mastra Studio](http://localhost:4111).
   - Open **Agents**, choose **Social writer** and send `Write an Instagram post about our winter sale`.
   - The agent writes the post and stops at **Approval required**. The phone shows the same text. Tap **Approve**.
   - Reload the conversation in Studio. The agent reports that the post is published. This demo only saves it in a local database table, `published_posts`.

## Try it out

- **Say no.** Tap **Deny**. Nothing is published, and the server log says `declined`.
- **Do not answer.** Set `ANSWER_WINDOW_MINUTES=1`, restart, and wait. Nothing is published, and the log says `nobody-answered`.
- **Restart while a question is open.** Ask for a post, stop the server, answer on the phone, and start the server again. It picks up the answer and continues the same run.
- **Ask two people.** Set `APPROVER_IDS=client,manager`, run `npm run connect` and connect both phones. The first answer decides, and the other question closes. If one says no before the post is out, it is not published.
- **Approve in Studio instead.** Click **Approve** in Studio. The question on the phone closes.

Without any keys, `npm test` runs all of these against a scripted model and a local stand-in for Pushary.

## How it works

| File                                      | What it does                                                                                                             |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `src/mastra/tools/publish-post.ts`        | The protected tool. `requireApproval: true` makes Mastra save the run and stop before it.                                |
| `src/mastra/approvals/phone-approvals.ts` | One pass: ask about each stopped post, close questions already decided in Studio, continue the runs that have an answer. |
| `src/mastra/approvals/worker.ts`          | Repeats that pass every two seconds as a Mastra worker.                                                                  |
| `src/mastra/tools/published-posts.ts`     | Stands in for the real channel.                                                                                          |

The model never decides who is asked. Those IDs come from your settings. The answer is read from Pushary, so the model cannot write its own approval.

If the server stops in the middle of publishing, the template does not publish again by itself, because the post may already be out. The log says `needs-a-look` with the run's ID, and says it again at every start.

## Customization

- Replace `publish` in `src/mastra/tools/published-posts.ts` with a call to your channel. Keep the tool call ID as the idempotency key.
- Look up the approver of the customer you are working for instead of reading `APPROVER_IDS`. Take the ID from your own database, never from the model.
- Return your draft's revision number instead of `DRAFT_VERSION` in `phone-approvals.ts`. A yes then counts only for the version the client saw. Everyone is asked again about a new version, so build the question from the same draft.
- Show a picture of the post with `images`. See [Show a picture or a video](https://github.com/Pushary/pushary-mastra#show-a-picture-or-a-video).
- Set `DATABASE_URL` and `DATABASE_AUTH_TOKEN` to use a hosted libSQL database. For Postgres, change the storage in `app.ts` and use `createPusharyPostgresStore`.
- Before you deploy, set [`server.auth`](https://mastra.ai/docs/auth/overview). Without it, anyone who can reach your server can approve a post through Mastra's own API.
- In production, register the callback in [`@pushary/mastra`](https://github.com/Pushary/pushary-mastra#receive-and-reconcile-an-answer) for an instant reaction, and run the pass every minute as a safety net.

## Documentation

- [`@pushary/mastra`](https://github.com/Pushary/pushary-mastra)
- [Mastra agent approval](https://mastra.ai/docs/agents/agent-approval)
- [Pushary with Mastra](https://pushary.com/docs/agents/build/mastra?utm_source=github&utm_medium=template&utm_campaign=template-client-approvals&utm_content=docs)

## About this template

Built and maintained by [Pushary](https://pushary.com/partners?utm_source=github&utm_medium=template&utm_campaign=template-client-approvals&utm_content=about), in the format of the Mastra templates. [Contributing](CONTRIBUTING.md). MIT licensed.
