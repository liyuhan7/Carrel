import { IconCheck, IconClose, IconLibrary } from './Icons'
import { ActionDialog } from './ActionDialog'
import { Select } from './Select'
import { DEFAULT_THEME, THEMES, useTheme } from '../lib/theme'
import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import {
  activeEndpoint, authLabel, authReady,
  enabledModels, hasEndpointKey, modelRows, presetOf, routeOf
} from '../lib/providers'
import type { AuthMethod, CredentialSource, ProviderConnection, SourceDetection } from '../types'
import '../pages-polish.css'
import { useModalA11y } from '../lib/useModalA11y'

const AUTH_LABEL: Record<AuthMethod, string> = {
  'api-key': 'API Key',
  oauth: '账号授权',
  'external-cli': '本机 CLI',
  none: '无需凭证'
}

const SOURCE_LABEL: Record<CredentialSource, string> = {
  codex: 'Codex CLI'
}

function expiredTag (expiresAt?: number): string {
  return expiresAt && expiresAt < Date.now() ? '（已过期）' : ''
}

/** Sidebar sections follow the catalog order (国内直连 / 海外直连 / 订阅通道 / 聚合/套餐 / 本地). */
function groupConnections (connections: ProviderConnection[]): Array<[string, ProviderConnection[]]> {
  const sections = new Map<string, ProviderConnection[]>()
  for (const connection of connections) {
    const group = presetOf(connection)?.group ?? '其他'
    sections.set(group, [...(sections.get(group) ?? []), connection])
  }
  return [...sections.entries()]
}

export function SettingsModal () {
  const connections = useStore((s) => s.connections)
  const activeModel = useStore((s) => s.activeModel)
  const catalogVersion = useStore((s) => s.catalogVersion)
  const closeSettings = useStore((s) => s.closeSettings)
  const updateConnection = useStore((s) => s.updateConnection)
  const setConnectionEndpoint = useStore((s) => s.setConnectionEndpoint)
  const toggleModel = useStore((s) => s.toggleModel)
  const addModel = useStore((s) => s.addModel)
  const setDefaultModel = useStore((s) => s.setDefaultModel)
  const setActiveModel = useStore((s) => s.setActiveModel)
  const saveKey = useStore((s) => s.saveKey)
  const clearKey = useStore((s) => s.clearKey)
  const setAuthMethod = useStore((s) => s.setAuthMethod)
  const setOAuthClientSecret = useStore((s) => s.setOAuthClientSecret)
  const beginOAuth = useStore((s) => s.beginOAuth)
  const signOut = useStore((s) => s.signOut)
  const detectSources = useStore((s) => s.detectSources)
  const importSource = useStore((s) => s.importSource)
  const refreshSubscription = useStore((s) => s.refreshSubscription)
  const refreshModels = useStore((s) => s.refreshModels)
  const refreshStaleModels = useStore((s) => s.refreshStaleModels)
  const notify = useStore((s) => s.notify)

  const requested = useStore((s) => s.settingsConnection)
  const [section, setSection] = useState<'models' | 'appearance'>('models')
  const [theme, setTheme] = useTheme()
  const [selected, setSelected] = useState(requested ?? activeModel.connectionId)
  const [key, setKey] = useState('')
  const [testing, setTesting] = useState(false)
  const testId = useRef(0)
  const [refreshing, setRefreshing] = useState(false)
  const [updatingKey, setUpdatingKey] = useState<'save' | 'remove' | null>(null)
  const [confirmRemoval, setConfirmRemoval] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [newModel, setNewModel] = useState('')
  const [detections, setDetections] = useState<Record<string, SourceDetection>>({})

  // Touch catalogVersion so hot remote catalog refreshes re-render model metadata.
  void catalogVersion

  const connection = connections.find((item) => item.id === selected) ?? connections[0]
  const preset = presetOf(connection)
  const currentEndpoint = activeEndpoint(connection)
  const models = enabledModels(connection)
  const rows = modelRows(connection)
  const enabledIds = connection.enabledModelIds
  const defaultModel = models.find((model) => model.modelId === connection.defaultModelId) ?? models[0]
  const authMethods = preset?.auth ?? ['api-key']
  const demoMode = connection.protocol === 'demo' || connection.authMethod === 'none'
  const keySaved = hasEndpointKey(connection)

  useModalA11y(true, closeSettings)

  useEffect(() => {
    setKey('')
    setNewModel('')
    if (preset?.sources?.length) void detectSources(preset.sources).then(setDetections)
    if (preset?.modelList === 'api' && authReady(connection)) {
      void refreshStaleModels(connection.id)
    }
  }, [selected, connection.endpointId])

  // A late response must not be shown against another connection or model.
  useEffect(() => {
    testId.current++
    setTesting(false)
    setResult(null)
  }, [connection.id, connection.endpointId, connection.authMethod, defaultModel?.modelId])

  const test = async () => {
    if (!defaultModel) {
      notify('先启用一个模型再测试连接', 'error')
      return
    }
    const id = ++testId.current
    setTesting(true)
    setResult(null)
    try {
      const response = await window.cs.testProvider({
        route: routeOf(connection, defaultModel),
        apiKey: key.trim() || undefined
      })
      if (id === testId.current) setResult(response)
    } catch (err) {
      if (id === testId.current) setResult({ ok: false, message: (err as Error).message })
    } finally {
      if (id === testId.current) setTesting(false)
    }
  }

  const changeKey = async (action: 'save' | 'remove') => {
    if (updatingKey) return
    setConfirmRemoval(false)
    setUpdatingKey(action)
    try {
      if (action === 'save') {
        await saveKey(connection.id, key.trim())
        setKey('')
        notify('密钥已保存')
      } else {
        await clearKey(connection.id)
        notify('已移除当前线路的密钥')
      }
    } catch {
      notify('未能更新密钥，请检查本地存储权限后重试。', 'error')
    } finally {
      setUpdatingKey(null)
    }
  }

  const refresh = async () => {
    if (refreshing) return
    setRefreshing(true)
    try {
      await refreshModels(connection.id)
    } catch {
      notify('模型列表更新失败，请检查接口地址和网络后重试。', 'error')
    } finally {
      setRefreshing(false)
    }
  }

  const credentialPane = () => {
    if (connection.authMethod === 'none') {
      return null
    }
    if (connection.authMethod === 'api-key') {
      return (
        <>
          <label className="field">
            <span>{currentEndpoint && currentEndpoint.id !== 'standard' ? `API Key（${currentEndpoint.label}）` : 'API Key'}</span>
            <input
              type="password"
              disabled={!!updatingKey}
              value={key}
              onChange={(event) => setKey(event.target.value)}
              placeholder={keySaved ? '已保存，输入新值可替换' : '粘贴 API Key'}
            />
          </label>
          <div className="form-row">
            <button type="button" className="btn btn-primary" disabled={!key.trim() || !!updatingKey} aria-busy={updatingKey === 'save'} onClick={() => void changeKey('save')}>
              {updatingKey === 'save' ? '保存中…' : '保存密钥'}
            </button>
            {keySaved ? (
              <button type="button" className="btn btn-ghost" aria-haspopup="dialog" disabled={!!updatingKey} aria-busy={updatingKey === 'remove'} onClick={() => setConfirmRemoval(true)}>
                {updatingKey === 'remove' ? '移除中…' : '移除密钥'}
              </button>
            ) : null}
            <span className="hint">{authLabel(connection)}</span>
          </div>
        </>
      )
    }
    if (connection.authMethod === 'oauth') {
      const hasBuiltinClient = Boolean(preset?.oauth?.clientId)
      return (
        <>
          {hasBuiltinClient ? null : (
            <>
              <label className="field">
                <span>OAuth 客户端 ID</span>
                <input
                  value={connection.oauthClientId ?? ''}
                  onChange={(event) => updateConnection(connection.id, { oauthClientId: event.target.value })}
                  placeholder="在服务商控制台创建桌面应用后填入"
                />
              </label>
              <label className="field">
                <span>客户端密钥（部分服务需要）</span>
                <input
                  type="password"
                  defaultValue=""
                  placeholder={connection.hasOAuthClient ? '已保存' : '可留空'}
                  onChange={(event) => {
                    if (event.target.value) void setOAuthClientSecret(connection.id, event.target.value)
                  }}
                />
              </label>
            </>
          )}
          <div className="form-row">
            <button type="button" className="btn btn-primary" onClick={() => void beginOAuth(connection.id)}>
              {connection.hasOAuth ? '重新登录 ChatGPT' : '使用 ChatGPT 账号登录'}
            </button>
            {connection.hasOAuth ? (
              <button type="button" className="btn btn-ghost" onClick={() => void signOut(connection.id)}>
                退出登录
              </button>
            ) : null}
            <span className="hint">
              {connection.hasOAuth
                ? `已授权${connection.oauthAccount ? ` · ${connection.oauthAccount}` : ''}${expiredTag(connection.oauthExpiresAt)}`
                : '未登录'}
            </span>
          </div>
        </>
      )
    }
    return (
      <>
        {(preset?.sources ?? []).map((source) => {
          const found = detections[source]
          return (
            <div className="auth-row" key={source}>
              <span>{SOURCE_LABEL[source]}</span>
              <span className="hint">{found?.found ? found.account || '已检测到登录状态' : '未检测到本地登录'}</span>
              <button
                type="button"
                className="btn btn-small"
                disabled={!found?.found}
                onClick={() => void importSource(connection.id, source)}
              >
                导入
              </button>
            </div>
          )
        })}
        <div className="form-row">
          <span className="hint">
            {connection.hasSubscription
              ? `已登录${connection.subscriptionAccount ? ` · ${connection.subscriptionAccount}` : ''}${expiredTag(connection.subscriptionExpiresAt)}`
              : '未登录'}
          </span>
          <span className="tool-spacer" />
          {connection.hasSubscription ? (
            <>
              <button type="button" className="btn btn-small" onClick={() => void refreshSubscription(connection.id)}>
                刷新状态
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => void signOut(connection.id)}>
                退出登录
              </button>
            </>
          ) : null}
        </div>
      </>
    )
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeSettings()
      }}
    >
      <div className="modal settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        {confirmRemoval && (
          <ActionDialog
            title="移除已保存的密钥？" action="移除密钥" danger
            onClose={() => setConfirmRemoval(false)} onConfirm={() => void changeKey('remove')}
          >
            <p className="action-subject">{connection.name}{currentEndpoint ? ` · ${currentEndpoint.label}` : ''}</p>
            <p>再次使用这条线路前需要重新输入密钥。其他线路的配置会保留。</p>
          </ActionDialog>
        )}
        <header className="modal-head settings-head">
          <div className="settings-head-left">
            <h2 id="settings-title">设置</h2>
            <div className="seg settings-tabs" role="tablist" aria-label="设置分区">
              <button
                type="button"
                role="tab"
                aria-selected={section === 'models'}
                aria-pressed={section === 'models'}
                onClick={() => setSection('models')}
              >
                模型服务
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={section === 'appearance'}
                aria-pressed={section === 'appearance'}
                onClick={() => setSection('appearance')}
              >
                外观主题
              </button>
            </div>
          </div>
          <button type="button" className="icon-btn" aria-label="关闭" title="关闭" onClick={closeSettings}>
            <IconClose />
          </button>
        </header>

        {section === 'appearance' ? (
          <div className="modal-body settings-appearance" role="tabpanel" aria-label="外观主题">
            <div className="appearance-head">
              <h3>主题色</h3>
            </div>
            <div className="theme-grid" role="radiogroup" aria-label="应用主题色">
              {THEMES.map((item) => {
                const active = theme === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    data-theme-choice={item.id}
                    className={`theme-card${active ? ' is-active' : ''}`}
                    onClick={() => setTheme(item.id)}
                  >
                    <span className="theme-swatch" style={{ background: item.canvas }} aria-hidden="true">
                      <span className="theme-swatch-rail" style={{ background: item.rail }}>
                        <i style={{ background: item.tab }} />
                      </span>
                      <span className="theme-swatch-body">
                        <span className="theme-swatch-pill" style={{ background: item.primary }} />
                        <span className="theme-swatch-bar" style={{ background: item.soft }} />
                      </span>
                    </span>
                    <span className="theme-meta">
                      <span className="theme-title-row">
                        <strong>{item.name}</strong>
                        {item.id === DEFAULT_THEME ? <span className="theme-default-tag">默认</span> : null}
                        {active ? <IconCheck size={14} className="theme-check" /> : null}
                      </span>
                      <span className="theme-mood">{item.mood}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        ) : (
        <div className="modal-body settings-body">
          <aside className="settings-providers" aria-label="模型服务列表">
            <div className="provider-scroll">
              {groupConnections(connections).map(([group, items]) => (
                <div key={group}>
                  <p className="provider-group">{group}</p>
                  {items.map((item) => {
                    const ready = authReady(item)
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`provider-item${item.id === connection.id ? ' is-active' : ''}`}
                        disabled={!!updatingKey}
                        onClick={() => setSelected(item.id)}
                      >
                        <span className="provider-name">{item.name}</span>
                        {item.id === activeModel.connectionId ? <span className="badge">当前</span> : null}
                        <span
                          className={`dot${ready ? ' is-ready' : ''}`}
                          title={ready ? '已就绪' : '未配置凭证'}
                          aria-hidden="true"
                        />
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>
          </aside>

          <div key={connection.id} className="provider-form" role="region" aria-label="模型服务配置">
            <h3>{connection.name}</h3>

            {preset?.endpoints && preset.endpoints.length > 1 ? (
              <div className="endpoint-switch">
                <div className="auth-tabs" role="group" aria-label="接入线路">
                  {preset.endpoints.map((ep) => {
                    const active = (connection.endpointId || 'standard') === ep.id
                    const hasEpKey = Boolean(connection.endpointKeys?.[ep.id])
                    return (
                      <button
                        key={ep.id}
                        type="button"
                        aria-pressed={active}
                        disabled={!!updatingKey}
                        onClick={() => setConnectionEndpoint(connection.id, ep.id)}
                      >
                        {ep.label}{hasEpKey ? ' · ✓' : ''}
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : null}

            {demoMode ? (
              <div className="demo-note">
                <span className="demo-note-mark" aria-hidden="true">
                  <IconLibrary size={18} />
                </span>
                <div className="demo-note-body">
                  <p className="demo-note-title">本地演示模式</p>
                  <p>当前为离线体验模式。选择左侧任意模型服务并完成登录后，即可使用真实模型。</p>
                </div>
              </div>
            ) : (
              <label className="field">
                <span>接口地址</span>
                <input
                  value={connection.baseUrl}
                  onChange={(event) => updateConnection(connection.id, { baseUrl: event.target.value })}
                  placeholder="https://api.example.com/v1"
                />
              </label>
            )}

            {authMethods.length > 1 ? (
              <div className="auth-tabs" role="group" aria-label="凭证方式">
                {authMethods.map((method) => (
                  <button
                    key={method}
                    type="button"
                    aria-pressed={connection.authMethod === method}
                    disabled={!!updatingKey}
                    onClick={() => setAuthMethod(connection.id, method)}
                  >
                    {AUTH_LABEL[method]}
                  </button>
                ))}
              </div>
            ) : null}

            {credentialPane()}

            {!demoMode || (defaultModel && activeModel.connectionId !== connection.id) ? (
              <div className="form-row">
                {demoMode ? null : (
                  <button type="button" className="btn" aria-busy={testing} disabled={testing} onClick={() => void test()}>
                    {testing ? '测试中…' : '测试连接'}
                  </button>
                )}
                {defaultModel ? (
                  <button
                    type="button"
                    className="btn"
                    disabled={activeModel.connectionId === connection.id && activeModel.modelId === defaultModel.modelId}
                    onClick={() => {
                      setActiveModel(connection.id, defaultModel.modelId)
                      notify(`已切换到 ${defaultModel.displayName}`)
                    }}
                  >
                    {activeModel.connectionId === connection.id && activeModel.modelId === defaultModel.modelId ? '正在使用' : '使用默认模型'}
                  </button>
                ) : null}
              </div>
            ) : null}

            {result ? <p role={result.ok ? 'status' : 'alert'} className={result.ok ? 'result is-ok' : 'result is-error'}>{result.message}</p> : null}

            <label className="field">
              <span>默认模型</span>
              <Select
                value={defaultModel?.modelId ?? ''}
                disabled={!models.length}
                onChange={(event) => setDefaultModel(connection.id, event.target.value)}
              >
                {!models.length && <option value="">请先启用一个模型</option>}
                {models.map((model) => (
                  <option key={model.modelId} value={model.modelId}>
                    {model.displayName}
                  </option>
                ))}
              </Select>
            </label>

            <div className="model-head">
              <span>可用模型</span>
              <span className="tool-spacer" />
              {demoMode ? null : (
                <button type="button" className="btn btn-small" disabled={refreshing} aria-busy={refreshing} onClick={() => void refresh()}>
                  {refreshing ? '更新中…' : '更新列表'}
                </button>
              )}
            </div>
            <div className="model-list">
              {rows.map((model) => (
                <div className="model-row" key={model.modelId}>
                  <input
                    id={`model-${connection.id}-${model.modelId}`}
                    type="checkbox"
                    checked={enabledIds.includes(model.modelId)}
                    onChange={(event) => toggleModel(connection.id, model.modelId, event.target.checked)}
                  />
                  <label className="model-name" htmlFor={`model-${connection.id}-${model.modelId}`}>
                    {model.displayName}
                  </label>
                  {connection.defaultModelId === model.modelId ? (
                    <span className="badge">默认</span>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-small btn-ghost"
                      disabled={!enabledIds.includes(model.modelId)}
                      onClick={() => setDefaultModel(connection.id, model.modelId)}
                    >
                      设为默认
                    </button>
                  )}
                </div>
              ))}
            </div>

            {demoMode ? null : (
              <div className="form-row model-add">
                <input
                  value={newModel}
                  onChange={(event) => setNewModel(event.target.value)}
                  placeholder="手填模型 ID"
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter') return
                    addModel(connection.id, newModel)
                    setNewModel('')
                  }}
                />
                <button
                  type="button"
                  className="btn"
                  disabled={!newModel.trim()}
                  onClick={() => {
                    addModel(connection.id, newModel)
                    setNewModel('')
                  }}
                >
                  添加模型
                </button>
              </div>
            )}
          </div>
        </div>
        )}

        <footer className="modal-foot settings-foot">
          <button type="button" className="btn btn-primary" onClick={closeSettings}>
            完成
          </button>
        </footer>
      </div>
    </div>
  )
}
