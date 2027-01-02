import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createAnthropic } from '@ai-sdk/anthropic'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { reasoningProviderOptions, reasoningRequestConfig } from '../electron/ai.mjs'
import { answerStream } from '../electron/ai.cjs'
import { describeModel, PRESETS, supportsReasoning } from '../src/lib/providers.ts'

async function captureRequestBody (runModelCall) {
  let captured
  const fakeFetch = async (_url, init) => {
    captured = JSON.parse(String(init.body || '{}'))
    return new Response(JSON.stringify({ error: { message: 'stop' } }), {
      status: 400,
      headers: { 'content-type': 'application/json' }
    })
  }
  await runModelCall(fakeFetch).catch(() => {})
  return captured
}

test('reasoningRequestConfig maps effort across protocols and domestic OpenAI-compatible vendors', () => {
  assert.deepEqual(reasoningRequestConfig({ protocol: 'openai-responses' }, 'auto'), {})
  assert.equal(reasoningProviderOptions({ protocol: 'openai-chat' }, undefined), undefined)
  assert.deepEqual(reasoningRequestConfig({ protocol: 'demo' }, 'high'), {})

  // OpenAI & ChatGPT Codex Responses API include forceReasoning + reasoningSummary
  assert.deepEqual(
    reasoningRequestConfig({ protocol: 'openai-responses', connectionId: 'openai', baseUrl: 'https://api.openai.com/v1' }, 'high'),
    { providerOptions: { openai: { reasoningEffort: 'high', forceReasoning: true, reasoningSummary: 'auto' } } }
  )
  assert.deepEqual(
    reasoningRequestConfig({ protocol: 'openai-responses', connectionId: 'openai-codex', baseUrl: 'https://chatgpt.com/backend-api/codex' }, 'medium'),
    { providerOptions: { openai: { reasoningEffort: 'medium', forceReasoning: true, reasoningSummary: 'auto' } } }
  )
  // xAI Grok Responses API forces reasoning without OpenAI-only reasoningSummary
  assert.deepEqual(
    reasoningRequestConfig({ protocol: 'openai-responses', connectionId: 'grok', baseUrl: 'https://api.x.ai/v1' }, 'high'),
    { providerOptions: { openai: { reasoningEffort: 'high', forceReasoning: true } } }
  )

  // Anthropic & Google delegate generation-specific mapping to AI SDK top-level `reasoning`
  assert.deepEqual(
    reasoningRequestConfig({ protocol: 'anthropic-messages' }, 'high'),
    { reasoning: 'high' }
  )
  assert.deepEqual(
    reasoningRequestConfig({ protocol: 'google-generate-content' }, 'medium'),
    { reasoning: 'medium', providerOptions: { google: { thinkingConfig: { includeThoughts: true } } } }
  )

  // DashScope (Qwen / 百炼) uses enable_thinking + thinking_budget
  assert.deepEqual(
    reasoningRequestConfig({ protocol: 'openai-chat', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1' }, 'low'),
    { providerOptions: { carrel: { enable_thinking: true, thinking_budget: 2048 } } }
  )
  assert.deepEqual(
    reasoningRequestConfig({ protocol: 'openai-chat', baseUrl: 'https://coding.dashscope.aliyuncs.com/v1' }, 'high'),
    { providerOptions: { carrel: { enable_thinking: true, thinking_budget: 16384 } } }
  )

  // DeepSeek & Zhipu GLM map low/medium/high -> low/high/max with thinking.enabled
  assert.deepEqual(
    reasoningRequestConfig({ protocol: 'openai-chat', baseUrl: 'https://api.deepseek.com/v1' }, 'low'),
    { providerOptions: { carrel: { thinking: { type: 'enabled' }, reasoningEffort: 'low' } } }
  )
  assert.deepEqual(
    reasoningRequestConfig({ protocol: 'openai-chat', baseUrl: 'https://api.deepseek.com/v1' }, 'medium'),
    { providerOptions: { carrel: { thinking: { type: 'enabled' }, reasoningEffort: 'high' } } }
  )
  assert.deepEqual(
    reasoningRequestConfig({ protocol: 'openai-chat', baseUrl: 'https://open.bigmodel.cn/api/paas/v4' }, 'high'),
    { providerOptions: { carrel: { thinking: { type: 'enabled' }, reasoningEffort: 'max' } } }
  )

  // Doubao & Kimi pass thinking.enabled + native low/medium/high
  assert.deepEqual(
    reasoningRequestConfig({ protocol: 'openai-chat', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3' }, 'medium'),
    { providerOptions: { carrel: { thinking: { type: 'enabled' }, reasoningEffort: 'medium' } } }
  )
  assert.deepEqual(
    reasoningRequestConfig({ protocol: 'openai-chat', baseUrl: 'https://api.moonshot.cn/v1' }, 'high'),
    { providerOptions: { carrel: { thinking: { type: 'enabled' }, reasoningEffort: 'high' } } }
  )

  // MiniMax & generic OpenAI-compatible gateways pass standard reasoningEffort
  assert.deepEqual(
    reasoningRequestConfig({ protocol: 'openai-chat', baseUrl: 'https://api.minimaxi.com/v1' }, 'low'),
    { providerOptions: { carrel: { reasoningEffort: 'low' } } }
  )
  assert.deepEqual(
    reasoningRequestConfig({ protocol: 'openai-chat', baseUrl: 'https://custom.example.com/v1' }, 'medium'),
    { providerOptions: { carrel: { reasoningEffort: 'medium' } } }
  )
})

test('wire JSON payloads actually carry vendor/SDK reasoning fields without silent drops', async () => {
  const prompt = [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }]

  // 1. DashScope sends top-level enable_thinking & thinking_budget
  const dashCfg = reasoningRequestConfig({ protocol: 'openai-chat', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1' }, 'high')
  const dashBody = await captureRequestBody((fetch) => {
    const p = createOpenAICompatible({ name: 'carrel', apiKey: 'k', baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1', fetch })
    return p.chatModel('qwen3.8-max').doStream({ prompt, providerOptions: dashCfg.providerOptions })
  })
  assert.equal(dashBody.enable_thinking, true)
  assert.equal(dashBody.thinking_budget, 16384)

  // 2. DeepSeek sends thinking: { type: 'enabled' } and reasoning_effort: 'max' on high
  const dsCfg = reasoningRequestConfig({ protocol: 'openai-chat', baseUrl: 'https://api.deepseek.com/v1' }, 'high')
  const dsBody = await captureRequestBody((fetch) => {
    const p = createOpenAICompatible({ name: 'carrel', apiKey: 'k', baseURL: 'https://api.deepseek.com/v1', fetch })
    return p.chatModel('deepseek-chat').doStream({ prompt, providerOptions: dsCfg.providerOptions })
  })
  assert.deepEqual(dsBody.thinking, { type: 'enabled' })
  assert.equal(dsBody.reasoning_effort, 'max')

  // 3. ChatGPT Codex Responses keeps store/instructions and adds reasoning.effort + summary
  const codexCfg = reasoningRequestConfig({ protocol: 'openai-responses', baseUrl: 'https://chatgpt.com/backend-api/codex' }, 'high')
  const codexBody = await captureRequestBody((fetch) => {
    const p = createOpenAI({ apiKey: 'k', baseURL: 'https://chatgpt.com/backend-api/codex', fetch })
    return p.responses('gpt-6.3-astra').doStream({
      prompt,
      providerOptions: {
        openai: { store: false, instructions: 'Be helpful.', ...codexCfg.providerOptions.openai }
      }
    })
  })
  assert.equal(codexBody.store, false)
  assert.equal(codexBody.instructions, 'Be helpful.')
  assert.deepEqual(codexBody.reasoning, { effort: 'high', summary: 'auto' })

  // 4. xAI Grok on Responses API is not silently dropped thanks to forceReasoning
  const grokCfg = reasoningRequestConfig({ protocol: 'openai-responses', baseUrl: 'https://api.x.ai/v1' }, 'medium')
  const grokBody = await captureRequestBody((fetch) => {
    const p = createOpenAI({ apiKey: 'k', baseURL: 'https://api.x.ai/v1', fetch })
    return p.responses('grok-4.7').doStream({ prompt, providerOptions: grokCfg.providerOptions })
  })
  assert.deepEqual(grokBody.reasoning, { effort: 'medium' })

  // 5. Anthropic adapts Claude 5.5 (adaptive + output_config.effort) vs Claude 4.5 (enabled + budget_tokens)
  const anthCfg = reasoningRequestConfig({ protocol: 'anthropic-messages' }, 'high')
  const claude5Body = await captureRequestBody((fetch) => {
    const p = createAnthropic({ apiKey: 'k', baseURL: 'https://api.anthropic.com/v1', fetch })
    return p('claude-sonnet-5-5').doStream({ prompt, reasoning: anthCfg.reasoning })
  })
  assert.equal(claude5Body.thinking?.type, 'adaptive')
  assert.equal(claude5Body.output_config?.effort, 'high')

  const claude45Body = await captureRequestBody((fetch) => {
    const p = createAnthropic({ apiKey: 'k', baseURL: 'https://api.anthropic.com/v1', fetch })
    return p('claude-sonnet-4-5').doStream({ prompt, reasoning: anthCfg.reasoning })
  })
  assert.equal(claude45Body.thinking?.type, 'enabled')
  assert.ok(claude45Body.thinking?.budget_tokens > 0)
  assert.equal(claude45Body.output_config, undefined)

  // 6. Google adapts Gemini 2.5 (thinkingBudget) vs Gemini 3+ (thinkingLevel) while keeping includeThoughts
  const googleCfg = reasoningRequestConfig({ protocol: 'google-generate-content' }, 'low')
  const g25Body = await captureRequestBody((fetch) => {
    const p = createGoogleGenerativeAI({ apiKey: 'k', baseURL: 'https://generativelanguage.googleapis.com/v1beta', fetch })
    return p('gemini-2.5-pro').doStream({ prompt, reasoning: googleCfg.reasoning, providerOptions: googleCfg.providerOptions })
  })
  assert.equal(g25Body.generationConfig?.thinkingConfig?.includeThoughts, true)
  assert.ok(g25Body.generationConfig?.thinkingConfig?.thinkingBudget > 0)
  assert.equal(g25Body.generationConfig?.thinkingConfig?.thinkingLevel, undefined)

  const g3Body = await captureRequestBody((fetch) => {
    const p = createGoogleGenerativeAI({ apiKey: 'k', baseURL: 'https://generativelanguage.googleapis.com/v1beta', fetch })
    return p('gemini-3.8-flash').doStream({ prompt, reasoning: googleCfg.reasoning, providerOptions: googleCfg.providerOptions })
  })
  assert.equal(g3Body.generationConfig?.thinkingConfig?.includeThoughts, true)
  assert.equal(g3Body.generationConfig?.thinkingConfig?.thinkingLevel, 'low')
})

test('answerStream forwards <think> blocks to onReasoning without leaking into answer text', () => {
  const answer = []
  const thinking = []
  const send = answerStream(
    (chunk) => answer.push(chunk),
    (chunk) => thinking.push(chunk)
  )
  for (const part of ['  <th', 'ink>先分析', '题意</thi', 'nk>\n最终', '结论']) {
    send(part)
  }
  assert.equal(thinking.join(''), '先分析题意')
  assert.equal(answer.join('').trim(), '最终结论')
})

test('supportsReasoning recognizes catalog tags and common reasoning model ids', () => {
  const deepseek = PRESETS.find((p) => p.id === 'deepseek')
  assert.ok(deepseek)
  const conn = {
    id: deepseek.id,
    presetId: deepseek.id,
    name: deepseek.name,
    protocol: deepseek.protocol,
    baseUrl: deepseek.baseUrl,
    authMethod: 'api-key',
    enabledModelIds: deepseek.models.map((m) => m.id)
  }
  assert.equal(supportsReasoning(describeModel(conn, deepseek.models[0].id)), true)
  assert.equal(supportsReasoning({ connectionId: 'doubao', modelId: 'doubao-seed-2-2-turbo-261215', displayName: 'Seed', input: ['text'], capabilities: [], provenance: 'preset' }), true)
  assert.equal(supportsReasoning({ connectionId: 'minimax', modelId: 'MiniMax-M4-Highspeed', displayName: 'M4', input: ['text'], capabilities: [], provenance: 'preset' }), true)
  assert.equal(supportsReasoning({ connectionId: 'openai', modelId: 'gpt-4o', displayName: 'GPT-4o', input: ['text'], capabilities: [], provenance: 'preset' }), false)
  assert.equal(supportsReasoning(undefined), false)
})
