import { serverlessChat } from '../../packages/ai-core/serverless-ai.mjs';

if (process.argv[2] !== '--allow-live-synthetic') {
  console.error('Use --allow-live-synthetic to send one synthetic FAQ to the configured model.');
  process.exit(2);
}

const entry = {
  id: 'approved-synthetic-faq',
  question: 'Where do I find the returns form?',
  answer: 'Open the Returns tab and select Request a return.',
};
let attempted = false;
let httpStatus = null;
let transportError = null;
const result = await serverlessChat({
  store_id: '11111111-1111-4111-8111-111111111111',
  role: 'customer',
  level: 'high',
  locale: 'en',
  question: entry.question,
  knowledge: [entry],
}, {
  timeoutMs: 6500,
  async fetchImpl(url, init) {
    attempted = true;
    try {
      const response = await fetch(url, init);
      httpStatus = response.status;
      return response;
    } catch (error) {
      transportError = String(error?.cause?.code ?? error?.name ?? 'FETCH_FAILED')
        .replace(/[^a-z0-9_]/gi, '').slice(0, 48);
      throw error;
    }
  },
});
const approvedSourceMatched = result.answer === entry.answer &&
  result.sources.length === 1 && result.sources[0] === entry.id;
console.log(JSON.stringify({
  attempted, httpStatus, transportError, mode: result.mode, degraded: result.degraded === true, approvedSourceMatched,
}));
if (!approvedSourceMatched || result.mode !== 'hybrid_rag_llm' || result.degraded) process.exitCode = 1;
