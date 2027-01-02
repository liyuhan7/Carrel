import type {
  ActiveModel, EndpointPreset, ModelCapability, ModelDescriptor, ModelRoute, ModelPreset, PersistedState,
  Protocol, ProviderConnection, ProviderPreset, RemoteModel, WorkspaceState
} from '../types'
import {
  CATALOG_PRESETS, cleanDisplayName, endpointOf, hotPresetModels, lookupCatalogMeta, normalizeModelId
} from './catalog.ts'

export { getRemoteCatalog, normalizeModelId, setRemoteCatalog } from './catalog.ts'

/**
 * Provider registry: preset catalog + hot remote metadata + user connections.
 */

export const PROTOCOL_LABEL: Record<Protocol, string> = {
  'openai-chat': 'OpenAI 兼容',
  'openai-responses': 'OpenAI Responses',
  'anthropic-messages': 'Anthropic Messages',
  'google-generate-content': 'Google Gemini',
  demo: '本地演示'
}

export const CAPABILITY_LABEL: Record<ModelCapability, string> = {
  tools: '工具调用',
  reasoning: '推理',
  'web-search': '联网搜索'
}

const TEXT: ModelDescriptor['input'] = ['text']

export const DEMO_PRESET: ProviderPreset = {
  id: 'demo',
  name: '演示模式',
  protocol: 'demo',
  baseUrl: '',
  group: '本地',
  auth: ['none'],
  modelList: 'registry',
  models: [{ id: 'demo', name: '本地演示' }]
}

/** Curated provider catalog: 国内直连 → 海外直连 → 订阅通道 → 聚合/套餐 → 本地. */
export const PRESETS: ProviderPreset[] = [...CATALOG_PRESETS, DEMO_PRESET]

/** How many catalog models a new connection enables; the rest stay one toggle away. */
const DEFAULT_ENABLED = 6

export function connectionFromPreset (preset: ProviderPreset): ProviderConnection {
  const modelIds = preset.models.slice(0, DEFAULT_ENABLED).map((model) => model.id)
  const firstEndpoint = preset.endpoints?.[0]
  return {
    id: preset.id,
    presetId: preset.id,
    name: preset.name,
    protocol: firstEndpoint?.protocol ?? preset.protocol,
    baseUrl: firstEndpoint?.baseUrl ?? preset.baseUrl,
    ...(firstEndpoint ? { endpointId: firstEndpoint.id } : {}),
    authMethod: preset.auth[0] ?? 'api-key',
    enabledModelIds: modelIds,
    defaultModelId: modelIds[0]
  }
}

export const DEFAULT_CONNECTIONS: ProviderConnection[] = PRESETS.map(connectionFromPreset)
export const DEFAULT_ACTIVE_MODEL: ActiveModel = { connectionId: 'demo', modelId: 'demo' }

export function presetOf (connection: ProviderConnection): ProviderPreset | undefined {
  return PRESETS.find((preset) => preset.id === connection.presetId)
}

export function activeEndpoint (connection: ProviderConnection): EndpointPreset | undefined {
  return endpointOf(presetOf(connection), connection.endpointId)
}

function activeModelsDevId (connection: ProviderConnection): string | undefined {
  return activeEndpoint(connection)?.modelsDevId ?? presetOf(connection)?.modelsDevId
}

/** Catalog entry for an id: exact match or normalized match inside hot preset models. */
function presetModel (connection: ProviderConnection, modelId: string): ModelPreset | undefined {
  const list = hotPresetModels(presetOf(connection), connection.endpointId)
  const exact = list.find((model) => model.id === modelId || model.apiModelId === modelId)
  if (exact) return exact
  const norm = normalizeModelId(modelId)
  if (!norm) return undefined
  return list.find((model) => normalizeModelId(model.apiModelId ?? model.id) === norm)
}

export function describeModel (connection: ProviderConnection, modelId: string): ModelDescriptor {
  const preset = presetModel(connection, modelId)
  const cached = connection.models?.find((model) => model.modelId === modelId)
  const remoteMeta = lookupCatalogMeta(modelId, activeModelsDevId(connection))
  const input = preset?.input ??
    (cached?.input?.includes('image') || remoteMeta?.input?.includes('image') ? ['text', 'image'] : cached?.input ?? remoteMeta?.input ?? TEXT)
  const capabilities = Array.from(new Set([
    ...(preset?.capabilities ?? []),
    ...(cached?.capabilities ?? []),
    ...(remoteMeta?.capabilities ?? [])
  ]))
  return {
    connectionId: connection.id,
    modelId,
    apiModelId: preset?.apiModelId ?? cached?.apiModelId ?? modelId,
    displayName: cleanDisplayName(preset?.name ?? cached?.displayName ?? remoteMeta?.name ?? modelId),
    protocol: preset?.protocol ?? cached?.protocol,
    contextWindow: preset?.contextWindow ?? cached?.contextWindow ?? remoteMeta?.contextWindow,
    input,
    capabilities,
    provenance: preset ? 'preset' : cached?.provenance ?? 'user'
  }
}

export function enabledModels (connection: ProviderConnection): ModelDescriptor[] {
  return connection.enabledModelIds.filter(Boolean).map((modelId) => describeModel(connection, modelId))
}

/**
 * Rows for the model picker. Once a provider's own list has been pulled it wins:
 * the bundled catalog is a snapshot, and services retire models it still lists.
 */
export function modelRows (connection: ProviderConnection): ModelDescriptor[] {
  const rows: ModelDescriptor[] = []
  const seen = new Set<string>()
  const push = (model: ModelDescriptor) => {
    if (seen.has(model.modelId)) return
    seen.add(model.modelId)
    rows.push(model)
  }
  if (connection.models?.length) {
    for (const model of connection.models) push(describeModel(connection, model.modelId))
  } else {
    for (const model of hotPresetModels(presetOf(connection), connection.endpointId)) {
      push(describeModel(connection, model.id))
    }
  }
  for (const modelId of connection.enabledModelIds) push(describeModel(connection, modelId))
  return rows
}

export function mergeDiscovered (connection: ProviderConnection, remote: RemoteModel[]): ModelDescriptor[] {
  const modelsDevId = activeModelsDevId(connection)
  const curated = hotPresetModels(presetOf(connection), connection.endpointId)
  const rankByNorm = new Map<string, number>()
  curated.forEach((m, index) => {
    const norm = normalizeModelId(m.apiModelId ?? m.id)
    if (norm && !rankByNorm.has(norm)) rankByNorm.set(norm, index)
  })
  const entries = remote.map((item, originalIndex) => {
    const preset = presetModel(connection, item.id)
    const remoteMeta = lookupCatalogMeta(item.id, modelsDevId)
    const input: ModelDescriptor['input'] = preset?.input?.includes('image') || remoteMeta?.input?.includes('image')
      ? ['text', 'image']
      : TEXT
    const capabilities = Array.from(new Set([
      ...(preset?.capabilities ?? []),
      ...(remoteMeta?.capabilities ?? [])
    ]))
    const norm = normalizeModelId(item.id)
    return {
      originalIndex,
      releaseDate: remoteMeta?.releaseDate || '',
      rank: rankByNorm.get(norm) ?? 9999,
      descriptor: {
        connectionId: connection.id,
        modelId: item.id,
        apiModelId: item.id,
        displayName: cleanDisplayName(preset?.name ?? item.name ?? remoteMeta?.name ?? item.id),
        protocol: preset?.protocol,
        contextWindow: preset?.contextWindow ?? remoteMeta?.contextWindow,
        input,
        capabilities,
        provenance: preset ? 'preset' : 'discovered'
      } as ModelDescriptor
    }
  })
  entries.sort((a, b) => {
    if (a.releaseDate !== b.releaseDate) return b.releaseDate.localeCompare(a.releaseDate)
    if (a.rank !== b.rank) return a.rank - b.rank
    return a.originalIndex - b.originalIndex
  })
  return entries.map((e) => e.descriptor)
}

/**
 * Keeps the user's picks that the provider still serves, rewriting catalog ids to the
 * ids the provider answers to; falls back to the first few when nothing survives.
 */
export function reconcileEnabled (
  connection: ProviderConnection,
  models: ModelDescriptor[]
): { enabledModelIds: string[], defaultModelId?: string } {
  const served = new Map<string, string>()
  const servedByNorm = new Map<string, string>()
  for (const model of models) {
    served.set(model.modelId, model.modelId)
    if (model.apiModelId) served.set(model.apiModelId, model.modelId)
    const norm = normalizeModelId(model.modelId)
    if (norm && !servedByNorm.has(norm)) servedByNorm.set(norm, model.modelId)
  }
  const resolve = (modelId: string): string | undefined => {
    const exact = served.get(modelId) ?? served.get(presetModel(connection, modelId)?.apiModelId ?? '')
    if (exact) return exact
    return servedByNorm.get(normalizeModelId(modelId))
  }
  const kept: string[] = []
  for (const modelId of connection.enabledModelIds) {
    const id = resolve(modelId)
    if (id && !kept.includes(id)) kept.push(id)
  }
  const enabledModelIds = kept.length ? kept : models.slice(0, DEFAULT_ENABLED).map((model) => model.modelId)
  const current = connection.defaultModelId ? resolve(connection.defaultModelId) : undefined
  return {
    enabledModelIds,
    defaultModelId: current ?? enabledModelIds[0]
  }
}

export interface ModelOption {
  connection: ProviderConnection
  model: ModelDescriptor
}

export function modelOptions (connections: ProviderConnection[]): ModelOption[] {
  return connections.flatMap((connection) => enabledModels(connection).map((model) => ({ connection, model })))
}

export interface ActiveRoute {
  connection: ProviderConnection
  model: ModelDescriptor
}

/** Resolves the current selection; falls back to the connection's default or first enabled model. */
export function activeRoute (connections: ProviderConnection[], active: ActiveModel | null | undefined): ActiveRoute | null {
  const connection = connections.find((item) => item.id === active?.connectionId)
  if (!connection) return null
  const models = enabledModels(connection)
  const model = models.find((item) => item.modelId === active?.modelId) ??
    models.find((item) => item.modelId === connection.defaultModelId) ??
    models[0]
  return model ? { connection, model } : null
}

export function routeOf (connection: ProviderConnection, model: ModelDescriptor): ModelRoute {
  return {
    connectionId: connection.id,
    endpointId: connection.endpointId,
    modelId: model.apiModelId ?? model.modelId,
    protocol: model.protocol ?? connection.protocol,
    baseUrl: connection.baseUrl,
    authMethod: connection.authMethod,
    projectId: connection.oauthProjectId
  }
}

export function hasEndpointKey (connection: ProviderConnection): boolean {
  const ep = connection.endpointId || 'standard'
  if (connection.endpointKeys && ep in connection.endpointKeys) {
    return Boolean(connection.endpointKeys[ep])
  }
  return Boolean(connection.hasKey)
}

function hasEnvironmentKey (connection: ProviderConnection): boolean {
  return Boolean(connection.environmentKeyUrl) && connection.baseUrl === connection.environmentKeyUrl &&
    connection.protocol === 'openai-chat' && (connection.endpointId || 'standard') === 'standard'
}

export function authReady (connection: ProviderConnection): boolean {
  if (connection.authMethod === 'none') return true
  if (connection.authMethod === 'oauth') return Boolean(connection.hasOAuth)
  if (connection.authMethod === 'external-cli') return Boolean(connection.hasSubscription)
  return hasEndpointKey(connection) || hasEnvironmentKey(connection)
}

export function authLabel (connection: ProviderConnection): string {
  if (connection.authMethod === 'none') return '无需凭证'
  if (connection.authMethod === 'oauth') {
    if (connection.hasOAuth) return '账号已授权'
    return '未登录'
  }
  if (hasEndpointKey(connection)) return '已保存密钥'
  return hasEnvironmentKey(connection) ? '使用环境变量 DEEPSEEK_API_KEY' : '未配置密钥'
}

export function supportsImage (model: ModelDescriptor | null | undefined): boolean {
  return Boolean(model?.input.includes('image'))
}

export function supportsTools (model: ModelDescriptor | null | undefined): boolean {
  if (!model) return false
  if (model.capabilities.includes('tools')) return true
  // Discovered and custom models lack catalog capability tags; assume tool support.
  return model.provenance !== 'preset'
}

const REASONING_MODEL_HINT = /(?:^|[-_/.])(?:o[134](?:$|[-_.])|gpt-[56]|deepseek-(?:r1|reasoner|chat|v4|flash)|qwq|qwen[34]|glm-[45]|kimi-k[23]|doubao-seed|minimax-m[34]|gemini-2\.5|gemini-[34]|claude-(?:sonnet|opus|haiku|fable)-[45]|grok-[345]|thinking|reasoner)/i
const NON_REASONING_MODEL_HINT = /(?:^|[-_/.])(?:demo|gpt-3\.5|gpt-4(?:o|o-mini|-turbo|\.1)?$|claude-3-haiku|gemini-1\.5|gemini-2\.0|deepseek-coder|grok-build)/i

export function supportsReasoning (model: ModelDescriptor | null | undefined): boolean {
  if (!model) return false
  if (model.capabilities.includes('reasoning')) return true
  const id = (model.apiModelId ?? model.modelId ?? '').trim()
  if (!id || NON_REASONING_MODEL_HINT.test(id)) return false
  return REASONING_MODEL_HINT.test(id)
}

interface LegacyProvider {
  id: string
  name: string
  kind: 'openai' | 'anthropic' | 'demo'
  baseUrl: string
  model: string
}

type SavedState = Partial<PersistedState> & {
  providers?: LegacyProvider[]
  activeProviderId?: string
  workspace?: WorkspaceState
}

const PRESET_ORDER = new Map(PRESETS.map((preset, index) => [preset.id, index]))

/** Accepts older state shapes, prunes retired providers, and preserves canonical order. */
export function adoptSaved (saved: SavedState | null | undefined): {
  connections: ProviderConnection[]
  activeModel: ActiveModel
} {
  if (saved?.connections?.length) {
    const savedById = new Map<string, ProviderConnection>()
    for (const raw of saved.connections) {
      if (!PRESET_ORDER.has(raw.presetId)) continue
      savedById.set(raw.presetId, normalizeConnection(raw))
    }
    const connections = PRESETS.map((preset) => savedById.get(preset.id) ?? connectionFromPreset(preset))
    const resolved = saved.activeModel ? activeRoute(connections, saved.activeModel) : null
    return {
      connections,
      activeModel: resolved
        ? { connectionId: resolved.connection.id, modelId: resolved.model.modelId }
        : fallbackActive(connections)
    }
  }
  if (saved?.providers?.length) {
    const migrated = new Map<string, ProviderConnection>()
    for (const provider of saved.providers) {
      if (!PRESET_ORDER.has(provider.id)) continue
      migrated.set(provider.id, legacyConnection(provider))
    }
    const connections = PRESETS.map((preset) => migrated.get(preset.id) ?? connectionFromPreset(preset))
    const picked = connections.find((item) => item.id === saved.activeProviderId)
    return {
      connections,
      activeModel: picked
        ? { connectionId: picked.id, modelId: picked.defaultModelId ?? picked.enabledModelIds[0] }
        : fallbackActive(connections)
    }
  }
  return { connections: DEFAULT_CONNECTIONS, activeModel: DEFAULT_ACTIVE_MODEL }
}

function normalizeConnection (connection: ProviderConnection): ProviderConnection {
  const preset = presetOf(connection)
  if (!preset) return connection
  const endpoint = endpointOf(preset, connection.endpointId)
  const allowedAuth = preset.auth
  const authMethod = allowedAuth.includes(connection.authMethod) ? connection.authMethod : allowedAuth[0]
  const fallbackIds = preset.models.slice(0, DEFAULT_ENABLED).map((model) => model.id)
  const enabledModelIds = connection.enabledModelIds?.length ? connection.enabledModelIds : fallbackIds
  const defaultModelId = connection.defaultModelId && enabledModelIds.includes(connection.defaultModelId)
    ? connection.defaultModelId
    : enabledModelIds[0]
  return {
    ...connection,
    name: preset.name,
    protocol: endpoint?.protocol ?? connection.protocol ?? preset.protocol,
    baseUrl: connection.baseUrl || endpoint?.baseUrl || preset.baseUrl,
    ...(endpoint ? { endpointId: endpoint.id } : { endpointId: undefined }),
    authMethod,
    enabledModelIds,
    defaultModelId,
    models: connection.models
  }
}

function legacyConnection (provider: LegacyProvider): ProviderConnection {
  const preset = PRESETS.find((item) => item.id === provider.id)
  const protocol: Protocol = preset?.protocol ?? (provider.kind === 'demo'
    ? 'demo'
    : provider.kind === 'anthropic' ? 'anthropic-messages' : 'openai-chat')
  const fallbackId = preset?.models[0]?.id || ''
  const modelId = protocol === 'demo' ? 'demo' : provider.model || fallbackId
  const firstEndpoint = preset?.endpoints?.[0]
  return {
    id: provider.id,
    presetId: provider.id,
    name: preset?.name ?? provider.name,
    protocol,
    baseUrl: provider.baseUrl || firstEndpoint?.baseUrl || preset?.baseUrl || '',
    ...(firstEndpoint ? { endpointId: firstEndpoint.id } : {}),
    authMethod: protocol === 'demo' ? 'none' : 'api-key',
    enabledModelIds: [modelId],
    defaultModelId: modelId
  }
}

function fallbackActive (connections: ProviderConnection[]): ActiveModel {
  const demo = connections.find((c) => c.id === 'demo')
  if (demo) return DEFAULT_ACTIVE_MODEL
  for (const connection of connections) {
    const [model] = enabledModels(connection)
    if (model) return { connectionId: connection.id, modelId: model.modelId }
  }
  return DEFAULT_ACTIVE_MODEL
}
