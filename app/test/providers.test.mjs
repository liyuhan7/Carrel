import { test } from 'node:test'
import assert from 'node:assert/strict'
import { environmentKey, environmentKeyUrl } from '../electron/environmentKey.cjs'
import {
  DEFAULT_ACTIVE_MODEL, PRESETS, activeEndpoint, activeRoute, adoptSaved, authReady,
  connectionFromPreset, describeModel, enabledModels, hasEndpointKey, mergeDiscovered,
  modelOptions, modelRows, normalizeModelId, reconcileEnabled, routeOf, setRemoteCatalog
} from '../src/lib/providers.ts'

const presetWithModels = PRESETS.find((preset) => preset.protocol !== 'demo' && preset.models.length)
const knownModelId = presetWithModels.models[0].id

test('DeepSeek environment credentials are restricted to the official standard API', () => {
  const env = { DEEPSEEK_API_KEY: 'dummy' }
  const connection = connectionFromPreset(PRESETS.find(p => p.id === 'deepseek'))
  const route = routeOf(connection, enabledModels(connection)[0])
  assert.equal(environmentKey(route, {}), null)
  assert.equal(environmentKey(route, env), 'dummy')
  for (const change of [
    { connectionId: 'other' }, { protocol: 'anthropic-messages' }, { endpointId: 'coding' },
    { authMethod: 'oauth' }, { baseUrl: 'https://api.deepseek.com.example.org/v1' },
    { baseUrl: 'http://api.deepseek.com/v1' }, { baseUrl: undefined, connectionId: 'other' }
  ]) assert.equal(environmentKey({ ...route, ...change }, env), null)
  const ready = { ...connection, environmentKeyUrl: environmentKeyUrl(connection.id, env) }
  assert.equal(authReady(ready), true)
  assert.equal(hasEndpointKey(ready), false)
  assert.equal(authReady({ ...ready, baseUrl: 'https://example.org/v1' }), false)
})

test('legacy provider list migrates to connections and keeps the active choice', () => {
  const { connections, activeModel } = adoptSaved({
    providers: [
      { id: 'demo', name: '演示模式', kind: 'demo', baseUrl: '', model: '本地演示' },
      { id: 'deepseek', name: 'DeepSeek', kind: 'openai', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
      { id: 'anthropic', name: 'Claude', kind: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-4-5' }
    ],
    activeProviderId: 'deepseek'
  })
  assert.equal(connections.length, PRESETS.length)
  const demo = connections.find((c) => c.id === 'demo')
  const deepseek = connections.find((c) => c.id === 'deepseek')
  const anthropic = connections.find((c) => c.id === 'anthropic')
  assert.deepEqual(demo.enabledModelIds, ['demo'])
  assert.equal(demo.authMethod, 'none')
  assert.deepEqual(deepseek.enabledModelIds, ['deepseek-chat'])
  assert.equal(deepseek.authMethod, 'api-key')
  assert.equal(anthropic.protocol, 'anthropic-messages')
  assert.deepEqual(activeModel, { connectionId: 'deepseek', modelId: 'deepseek-chat' })
})

test('adoptSaved prunes removed providers, drops custom/gemini oauth, and preserves canonical order', () => {
  const { connections, activeModel } = adoptSaved({
    connections: [
      { id: 'claude-code', presetId: 'claude-code', name: 'Claude 订阅', protocol: 'anthropic-messages', baseUrl: '', authMethod: 'external-cli', enabledModelIds: ['claude-sonnet-5'] },
      { id: 'copilot', presetId: 'copilot', name: 'Copilot', protocol: 'openai-chat', baseUrl: '', authMethod: 'api-key', enabledModelIds: ['gpt-5'] },
      { id: 'custom-1234', presetId: 'custom', name: '自定义', protocol: 'openai-chat', baseUrl: 'https://x.test/v1', authMethod: 'api-key', enabledModelIds: ['m1'] },
      { id: 'gemini', presetId: 'gemini', name: 'Gemini', protocol: 'google-generate-content', baseUrl: '', authMethod: 'oauth', enabledModelIds: [] }
    ],
    activeModel: { connectionId: 'claude-code', modelId: 'claude-sonnet-5' }
  })
  assert.deepEqual(connections.map((c) => c.id), PRESETS.map((p) => p.id))
  const gemini = connections.find((c) => c.id === 'gemini')
  assert.equal(gemini.authMethod, 'api-key')
  assert.ok(gemini.enabledModelIds.length > 0, 'empty saved picks backfill latest models')
  assert.deepEqual(activeModel, DEFAULT_ACTIVE_MODEL)
})

test('exact 14 curated presets ship in required section order with non-empty chat models', () => {
  const expectedOrder = [
    ['deepseek', '国内直连'],
    ['zhipu', '国内直连'],
    ['moonshot', '国内直连'],
    ['dashscope', '国内直连'],
    ['doubao', '国内直连'],
    ['minimax', '国内直连'],
    ['openai', '海外直连'],
    ['anthropic', '海外直连'],
    ['gemini', '海外直连'],
    ['grok', '海外直连'],
    ['openai-codex', '订阅通道'],
    ['opencode', '聚合/套餐'],
    ['commandcode', '聚合/套餐'],
    ['demo', '本地']
  ]
  assert.deepEqual(PRESETS.map((p) => [p.id, p.group]), expectedOrder)
  for (const preset of PRESETS) {
    assert.ok(preset.models.length > 0, `${preset.id} ships models`)
    const ids = preset.models.map((m) => m.id)
    assert.equal(new Set(ids).size, ids.length, `${preset.id} model ids are unique`)
    for (const model of preset.models) {
      assert.doesNotMatch(model.id, /embed|image-01|wanx|seedream|cogview|grok-imagine/i, `${preset.id}/${model.id} is chat-capable`)
    }
  }
  const gemini = PRESETS.find((p) => p.id === 'gemini')
  assert.deepEqual(gemini.auth, ['api-key'])
  const codex = PRESETS.find((p) => p.id === 'openai-codex')
  assert.deepEqual(codex.auth, ['oauth', 'external-cli'])
  assert.deepEqual(codex.sources, ['codex'])
  assert.equal(codex.oauth?.clientId, 'app_EMoamEEZ73f0CkXaXp7hrann')
  assert.equal(codex.oauth?.redirectPort, 1455)
  assert.equal(codex.oauth?.redirectPath, '/auth/callback')
  assert.equal(codex.modelList, 'api')
})

test('domestic direct providers expose Coding Plan endpoints with per-endpoint key readiness', () => {
  for (const id of ['zhipu', 'moonshot', 'dashscope', 'doubao', 'minimax']) {
    const preset = PRESETS.find((p) => p.id === id)
    assert.ok(preset.endpoints && preset.endpoints.length === 2, `${id} has standard + coding endpoints`)
  }
  const dashscope = PRESETS.find((p) => p.id === 'dashscope')
  const conn = {
    ...connectionFromPreset(dashscope),
    endpointId: 'standard',
    endpointKeys: { standard: true, coding: false }
  }
  assert.equal(activeEndpoint(conn)?.id, 'standard')
  assert.equal(hasEndpointKey(conn), true)
  assert.equal(authReady(conn), true)

  const switched = { ...conn, endpointId: 'coding', baseUrl: dashscope.endpoints[1].baseUrl }
  assert.equal(activeEndpoint(switched)?.id, 'coding')
  assert.equal(hasEndpointKey(switched), false)
  assert.equal(authReady(switched), false)
  assert.equal(routeOf(switched, describeModel(switched, switched.enabledModelIds[0])).endpointId, 'coding')
})

test('catalog models keep their metadata, unknown hand-typed ids fall back cleanly', () => {
  const connection = {
    id: presetWithModels.id,
    presetId: presetWithModels.id,
    name: presetWithModels.name,
    protocol: presetWithModels.protocol,
    baseUrl: presetWithModels.baseUrl,
    authMethod: 'api-key',
    enabledModelIds: [knownModelId, 'my-completely-unknown-model']
  }
  const known = describeModel(connection, knownModelId)
  assert.equal(known.provenance, 'preset')
  assert.equal(known.displayName, presetWithModels.models[0].name)

  const unknown = describeModel(connection, 'my-completely-unknown-model')
  assert.equal(unknown.provenance, 'user')
  assert.deepEqual(unknown.input, ['text'])

  assert.deepEqual(modelOptions([connection]).map((option) => option.model.modelId), [knownModelId, 'my-completely-unknown-model'])
  assert.deepEqual(routeOf(connection, unknown), {
    connectionId: connection.id,
    endpointId: undefined,
    modelId: 'my-completely-unknown-model',
    protocol: presetWithModels.protocol,
    baseUrl: presetWithModels.baseUrl,
    authMethod: 'api-key',
    projectId: undefined
  })
})

test('remote models.dev catalog enriches discovered and hand-typed ids via normalized matching and hot-updates lists', () => {
  setRemoteCatalog({
    version: 1,
    source: 'models.dev',
    fetchedAt: Date.now(),
    providers: {
      'alibaba-coding-plan-cn': [
        { id: 'qwen4-coder-max', name: 'Qwen4 Coder Max', contextWindow: 512000, input: ['text', 'image'], capabilities: ['tools', 'reasoning'] }
      ],
      openai: [
        { id: 'gpt-6.5-nova', name: 'GPT-6.5 Nova', contextWindow: 1000000, input: ['text', 'image'], capabilities: ['tools', 'reasoning'] }
      ]
    },
    byNormId: {
      'gpt-6-5-nova': { name: 'GPT-6.5 Nova', contextWindow: 1000000, input: ['text', 'image'], capabilities: ['tools', 'reasoning'] }
    }
  })

  try {
    assert.equal(normalizeModelId('openai/gpt-6.5-nova-20261215'), 'gpt-6-5-nova')

    // Hand-typed model with vendor prefix + date suffix resolves remote metadata.
    const openaiConn = connectionFromPreset(PRESETS.find((p) => p.id === 'openai'))
    const enriched = describeModel(openaiConn, 'openai/gpt-6.5-nova-20261215')
    assert.equal(enriched.contextWindow, 1000000)
    assert.deepEqual(enriched.input, ['text', 'image'])
    assert.ok(enriched.capabilities.includes('reasoning'))
    assert.ok(enriched.capabilities.includes('tools'))

    // Redundant OpenRouter-style "Vendor: Model" prefixes are stripped from display names.
    const [cleaned] = mergeDiscovered(openaiConn, [{ id: 'custom-ds', name: 'DeepSeek: DeepSeek V4.1 Flash' }])
    assert.equal(cleaned.displayName, 'DeepSeek V4.1 Flash')

    // Registry provider (openai-codex) hot-receives newly published GPT models from remote cache.
    const codexConn = connectionFromPreset(PRESETS.find((p) => p.id === 'openai-codex'))
    assert.ok(modelRows(codexConn).some((m) => m.modelId === 'gpt-6.5-nova'))

    // Coding Plan endpoint uses its dedicated models.dev Coding Plan lineup when cached.
    const dashCoding = {
      ...connectionFromPreset(PRESETS.find((p) => p.id === 'dashscope')),
      endpointId: 'coding',
      enabledModelIds: []
    }
    assert.deepEqual(modelRows(dashCoding).map((m) => m.modelId), ['qwen4-coder-max'])
  } finally {
    setRemoteCatalog(null)
  }
})

test('discovered models merge under catalog metadata', () => {
  const connection = {
    id: presetWithModels.id,
    presetId: presetWithModels.id,
    name: presetWithModels.name,
    protocol: presetWithModels.protocol,
    baseUrl: presetWithModels.baseUrl,
    authMethod: 'api-key',
    enabledModelIds: []
  }
  const merged = mergeDiscovered(connection, [
    { id: knownModelId },
    { id: 'brand-new-model', name: 'Brand New' }
  ])
  assert.equal(merged[0].provenance, 'preset')
  assert.equal(merged[1].provenance, 'discovered')
  assert.equal(merged[1].displayName, 'Brand New')
  assert.equal(merged[1].apiModelId, 'brand-new-model')
})

test('auth readiness follows the selected credential method', () => {
  const base = { id: 'x', presetId: 'deepseek', name: 'X', protocol: 'openai-chat', baseUrl: '', enabledModelIds: [] }
  assert.equal(authReady({ ...base, authMethod: 'api-key', hasKey: true }), true)
  assert.equal(authReady({ ...base, authMethod: 'api-key', hasKey: false }), false)
  assert.equal(authReady({ ...base, authMethod: 'oauth', hasOAuth: true }), true)
  assert.equal(authReady({ ...base, authMethod: 'external-cli', hasSubscription: true }), true)
  assert.equal(authReady({ ...base, authMethod: 'none' }), true)
})

test('activeRoute prefers the requested model, then the default', () => {
  const connection = {
    id: presetWithModels.id,
    presetId: presetWithModels.id,
    name: presetWithModels.name,
    protocol: presetWithModels.protocol,
    baseUrl: presetWithModels.baseUrl,
    authMethod: 'api-key',
    enabledModelIds: presetWithModels.models.map((model) => model.id),
    defaultModelId: presetWithModels.models[0].id
  }
  const picked = activeRoute([connection], { connectionId: connection.id, modelId: connection.enabledModelIds[1] ?? connection.enabledModelIds[0] })
  assert.equal(picked.model.modelId, connection.enabledModelIds[1] ?? connection.enabledModelIds[0])
})

test('a fresh install starts on the demo preset', () => {
  const { connections, activeModel } = adoptSaved(null)
  assert.equal(connections.length, PRESETS.length)
  assert.deepEqual(activeModel, DEFAULT_ACTIVE_MODEL)
})

test('a model that needs another protocol routes to it', () => {
  const preset = PRESETS.find((item) => item.models.some((model) => model.protocol))
  assert.ok(preset, 'a catalog model declares its own protocol')
  const model = preset.models.find((item) => item.protocol)
  const connection = connectionFromPreset(preset)
  const route = routeOf(connection, describeModel(connection, model.id))
  assert.equal(route.protocol, model.protocol)
  assert.equal(route.modelId, model.apiModelId ?? model.id)
})

test('a pulled list replaces the bundled snapshot in the model picker', () => {
  const preset = PRESETS.find((item) => item.id === 'opencode')
  const connection = { ...connectionFromPreset(preset), enabledModelIds: [] }
  assert.ok(modelRows(connection).length > 0, 'the compact catalog fills the list before any pull')
  const refreshed = {
    ...connection,
    models: mergeDiscovered(connection, [{ id: 'deepseek-v4.1-flash' }, { id: 'kimi-k3' }])
  }
  assert.deepEqual(modelRows(refreshed).map((row) => row.modelId), ['deepseek-v4.1-flash', 'kimi-k3'])
})

test('refreshing drops picks the provider no longer serves and matches normalized ids', () => {
  const connection = {
    id: 'opencode',
    presetId: 'opencode',
    name: 'OpenCode Go',
    protocol: 'openai-chat',
    baseUrl: 'https://opencode.ai/zen/go/v1',
    authMethod: 'api-key',
    enabledModelIds: ['deepseek-flash', 'glm-5.2'],
    defaultModelId: 'deepseek-flash'
  }
  const models = mergeDiscovered(connection, [{ id: 'glm-5.2' }, { id: 'kimi-k3' }])
  assert.deepEqual(reconcileEnabled(connection, models), {
    enabledModelIds: ['glm-5.2'],
    defaultModelId: 'glm-5.2'
  })
  const aliased = { ...connection, enabledModelIds: ['deepseek-v4-1-flash'], defaultModelId: 'deepseek-v4-1-flash' }
  const served = mergeDiscovered(connection, [{ id: 'deepseek-v4.1-flash' }])
  assert.deepEqual(reconcileEnabled(aliased, served), {
    enabledModelIds: ['deepseek-v4.1-flash'],
    defaultModelId: 'deepseek-v4.1-flash'
  })
  assert.deepEqual(reconcileEnabled(connection, models.slice(1)), {
    enabledModelIds: ['kimi-k3'],
    defaultModelId: 'kimi-k3'
  })
})
