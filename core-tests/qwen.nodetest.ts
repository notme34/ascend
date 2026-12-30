import test from 'node:test';
import assert from 'node:assert/strict';
import { qwenRuntime, type LlamaLike } from '../lib/core/features/assistant/qwen';
import { assistantService } from '../lib/core/features/assistant/assistant';
import { setup } from './helpers';

const request = { prompt: 'hi', context: [], maxTokens: 10, temperature: 0.2 };
function fake(path: string | null = '/model.gguf') {
  const calls = { load: 0, release: 0 };
  let finish: ((r: { text: string; interrupted?: boolean }) => void) | undefined;
  const llama: LlamaLike = {
    completion: () => new Promise((resolve) => { finish = resolve; }),
    stopCompletion: async () => finish?.({ text: 'partial', interrupted: true }),
    release: async () => { calls.release++; },
  };
  const runtime = qwenRuntime({ verifiedModelPath: async () => path, load: async () => { calls.load++; return llama; } });
  const reply = async (text: string) => { await new Promise((r) => setImmediate(r)); finish!({ text }); };
  return { runtime, calls, reply };
}

test('qwen: one context is shared and thinking text is removed', async () => {
  const { runtime, calls, reply } = fake();
  const a = runtime.generate(request), b = runtime.generate(request);
  await reply('<think>x</think> one'); assert.equal((await a).text, 'one');
  await reply('two'); assert.equal((await b).text, 'two');
  assert.equal(calls.load, 1);
  await runtime.dispose(); assert.equal(calls.release, 1);
});

test('qwen: cancel drops the running and the queued request', async () => {
  const { runtime } = fake();
  const a = assert.rejects(runtime.generate(request), /cancelled/), b = assert.rejects(runtime.generate(request), /cancelled/);
  await new Promise((r) => setImmediate(r));
  await runtime.cancel(); await a; await b;
});

test('qwen: without a model nothing loads and the assistant uses its rules', async () => {
  const { runtime, calls } = fake(null);
  const result = await assistantService(setup().ctx, { local: runtime }).respond({ task: 'general', userMessage: 'hi' });
  assert.equal(result.source, 'rules'); assert.equal(calls.load, 0);
});

test('a credit balance question is answered from the ledger, not the model', async () => {
  const { runtime, calls } = fake();
  const result = await assistantService(setup().ctx, { local: runtime }).respond({ task: 'general', userMessage: 'How many time credits do I have?' });
  assert.equal(result.source, 'rules'); assert.match(result.text, /0 minutes/); assert.equal(calls.load, 0);
});
