'use strict'

const DEEPSEEK_URL = 'https://api.deepseek.com/v1'

// The renderer can edit the base URL. Only the main process may resolve a key.
function environmentKeyUrl (id, env = process.env) {
  return id === 'deepseek' && env.DEEPSEEK_API_KEY?.trim() ? DEEPSEEK_URL : undefined
}

function environmentKey (route, env = process.env) {
  const url = environmentKeyUrl(route.connectionId, env)
  if (!url || route.baseUrl !== url || route.protocol !== 'openai-chat' ||
      route.authMethod !== 'api-key' || (route.endpointId || 'standard') !== 'standard') return null
  return env.DEEPSEEK_API_KEY.trim()
}

module.exports = { environmentKeyUrl, environmentKey }
