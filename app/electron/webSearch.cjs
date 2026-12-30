'use strict'
// Built-in web search and public webpage reader for Electron main.

const dns = require('node:dns')
const net = require('node:net')
const { appFetch } = require('./http.cjs')

const DEFAULT_TIMEOUT_MS = 10000
const MAX_RESULTS = 6
const MAX_SNIPPET_CHARS = 900
const MAX_PAGE_BYTES = 1024 * 1024
const MAX_PAGE_TEXT_CHARS = 4500
const MAX_READ_PAGES_PER_TURN = 2
const EXA_MCP_ENDPOINT = 'https://mcp.exa.ai/mcp'

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const ANTIBOT_PATTERNS = [
  /cf-turnstile/i,
  /g-recaptcha/i,
  /hcaptcha/i,
  /verify you are human/i,
  /unusual traffic/i,
  /attention required!\s*\|\s*cloudflare/i,
  /just a moment\.\.\./i,
  /人机验证/,
  /安全验证/
]

/**
 * Returns the native search provider key for supported first-party endpoints.
 * Non-native routes return null and use the built-in web search tools.
 */
function supportsNativeSearchRoute (route, hasCustomTools = false) {
  if (!route || !route.protocol) return null
  let host = ''
  try {
    host = new URL(String(route.baseUrl || '')).hostname.toLowerCase()
  } catch {
    host = ''
  }
  if (route.protocol === 'openai-responses' && host === 'api.openai.com') {
    return 'openai'
  }
  if (route.protocol === 'anthropic-messages' && host === 'api.anthropic.com') {
    return 'anthropic'
  }
  // Google Gemini disallows combining built-in googleSearch with custom function tools.
  if (route.protocol === 'google-generate-content' && host === 'generativelanguage.googleapis.com' && !hasCustomTools) {
    return 'google'
  }
  return null
}

function decodeEntities (str) {
  return String(str || '')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = Number.parseInt(hex, 16)
      return Number.isFinite(code) ? String.fromCodePoint(code) : ''
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : ''
    })
}

function stripTags (html) {
  return decodeEntities(String(html || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
}

function siteNameOf (rawUrl) {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

function isBlockedHtml (html) {
  const sample = String(html || '').slice(0, 6000)
  return ANTIBOT_PATTERNS.some((re) => re.test(sample))
}

// ─── SSRF protection ───────────────────────────────────────────────────────

function isPrivateIpv4 (ip) {
  const parts = ip.split('.').map(Number)
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true
  const [a, b] = parts
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a >= 224) return true
  return false
}

function isPrivateIp (address) {
  const addr = String(address || '').trim().toLowerCase()
  const kind = net.isIP(addr)
  if (kind === 4) return isPrivateIpv4(addr)
  if (kind === 6) {
    if (addr === '::1' || addr === '::') return true
    if (addr.startsWith('::ffff:')) return isPrivateIpv4(addr.slice(7))
    if (addr.startsWith('fc') || addr.startsWith('fd')) return true
    if (addr.startsWith('fe8') || addr.startsWith('fe9') || addr.startsWith('fea') || addr.startsWith('feb')) return true
    return false
  }
  return true
}

async function assertSafePublicUrl (rawUrl, lookupImpl) {
  let parsed
  try {
    parsed = new URL(String(rawUrl || '').trim())
  } catch {
    throw new Error('无效的网页地址')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('仅允许读取 http 或 https 网页')
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('出于安全限制，不允许访问本机或内网地址')
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error('出于安全限制，不允许访问私有或保留 IP 地址')
    return parsed.toString()
  }
  const lookup = lookupImpl || ((h) => dns.promises.lookup(h, { all: true }))
  let records
  try {
    records = await lookup(host)
  } catch {
    throw new Error(`无法解析域名：${host}`)
  }
  const list = Array.isArray(records) ? records : [records]
  if (list.length === 0) throw new Error(`域名未返回有效地址：${host}`)
  for (const rec of list) {
    if (isPrivateIp(rec?.address)) {
      throw new Error('出于安全限制，目标域名指向内网地址，已拒绝访问')
    }
  }
  return parsed.toString()
}

async function fetchWithTimeout (url, options, fetchImpl, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const upstream = options?.signal
  const onAbort = () => controller.abort()
  if (upstream) {
    if (upstream.aborted) controller.abort()
    else upstream.addEventListener('abort', onAbort, { once: true })
  }
  try {
    const fn = fetchImpl || appFetch
    return await fn(url, { ...options, signal: controller.signal })
  } finally {
    clearTimeout(timer)
    if (upstream) upstream.removeEventListener('abort', onAbort)
  }
}

function normalizeResults (items, limit) {
  const seen = new Set()
  const out = []
  for (const item of items) {
    const url = String(item?.url || '').trim()
    if (!/^https?:\/\//i.test(url)) continue
    if (seen.has(url)) continue
    seen.add(url)
    const title = String(item?.title || '').replace(/\s+/g, ' ').trim() || siteNameOf(url)
    const snippet = String(item?.snippet || '').replace(/\s+/g, ' ').trim().slice(0, MAX_SNIPPET_CHARS)
    out.push({
      title,
      url,
      snippet,
      siteName: item?.siteName || siteNameOf(url),
      ...(item?.publishedDate ? { publishedDate: String(item.publishedDate) } : {})
    })
    if (out.length >= limit) break
  }
  return out
}

// ─── Exa search ────────────────────────────────────────────────────────────

function parseExaMcpText (rawText, limit) {
  const text = String(rawText || '').trim()
  if (!text) return []
  const blocks = text.split(/\n(?=Title:\s)/)
  const items = []
  for (const block of blocks) {
    const titleMatch = block.match(/^Title:\s*(.+)$/m)
    const urlMatch = block.match(/^URL:\s*(https?:\/\/\S+)$/m)
    if (!urlMatch) continue
    const pubMatch = block.match(/^Published:\s*(.+)$/m)
    const bodyMatch = block.match(/^(?:Highlights|Text):\s*\n([\s\S]*)$/m)
    const publishedRaw = pubMatch?.[1]?.trim()
    const publishedDate = publishedRaw && publishedRaw !== 'N/A' ? publishedRaw.slice(0, 10) : undefined
    const snippet = bodyMatch
      ? stripTags(bodyMatch[1]).replace(/\s*\.\.\.\s*/g, ' … ').trim()
      : ''
    items.push({
      title: titleMatch ? titleMatch[1].trim() : siteNameOf(urlMatch[1]),
      url: urlMatch[1].trim(),
      snippet,
      publishedDate
    })
    if (items.length >= limit * 2) break
  }
  return normalizeResults(items, limit)
}

function extractMcpJsonPayload (rawBody) {
  const body = String(rawBody || '').trim()
  if (!body) return null
  if (body.startsWith('{')) return JSON.parse(body)
  const lines = body.split(/\r?\n/)
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim()
    if (line.startsWith('data:')) {
      const jsonStr = line.slice(5).trim()
      if (!jsonStr || jsonStr === '[DONE]') continue
      try {
        return JSON.parse(jsonStr)
      } catch {}
    }
  }
  return null
}

async function searchExaMcp ({ query, limit, signal, fetchImpl }) {
  const res = await fetchWithTimeout(EXA_MCP_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream'
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'web_search_exa',
        arguments: { query, numResults: limit }
      }
    }),
    signal
  }, fetchImpl, DEFAULT_TIMEOUT_MS)
  if (!res.ok) {
    return { ok: false, query, results: [], error: `联网检索暂时不可用（HTTP ${res.status}）` }
  }
  const raw = await res.text()
  const payload = extractMcpJsonPayload(raw)
  const contentText = payload?.result?.content?.find?.((c) => c?.type === 'text')?.text || ''
  if (payload?.result?.isError) {
    return { ok: false, query, results: [], error: '联网检索返回异常' }
  }
  const results = parseExaMcpText(contentText, limit)
  return {
    ok: results.length > 0,
    query,
    results,
    ...(results.length ? {} : { error: '未检索到相关网页' })
  }
}

// ─── DuckDuckGo fallback ───────────────────────────────────────────────────

function unwrapDuckDuckGoUrl (href) {
  const decoded = decodeEntities(href)
  const candidate = decoded.startsWith('//') ? `https:${decoded}` : decoded
  try {
    const parsed = new URL(candidate, 'https://html.duckduckgo.com')
    const uddg = parsed.searchParams.get('uddg')
    if (uddg && /^https?:\/\//i.test(uddg)) return uddg
    return parsed.toString()
  } catch {
    return candidate
  }
}

function parseDuckDuckGoHtml (html, limit) {
  const items = []
  const blockRe = /<div[^>]*class="[^"]*result(?:__body)?[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/gi
  for (const match of String(html || '').matchAll(blockRe)) {
    const block = match[1]
    const linkMatch = block.match(/<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i)
    if (!linkMatch) continue
    const url = unwrapDuckDuckGoUrl(linkMatch[1])
    if (!/^https?:\/\//i.test(url)) continue
    const title = stripTags(linkMatch[2])
    const snipMatch = block.match(/<(?:a|div)[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div)>/i)
    const snippet = snipMatch ? stripTags(snipMatch[1]) : ''
    items.push({ title, url, snippet })
    if (items.length >= limit * 2) break
  }
  if (items.length === 0) {
    const anchorRe = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi
    for (const match of String(html || '').matchAll(anchorRe)) {
      const url = unwrapDuckDuckGoUrl(match[1])
      if (!/^https?:\/\//i.test(url)) continue
      items.push({ title: stripTags(match[2]), url, snippet: '' })
      if (items.length >= limit * 2) break
    }
  }
  return normalizeResults(items, limit)
}

async function searchDuckDuckGo ({ query, limit, signal, fetchImpl }) {
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`
  const res = await fetchWithTimeout(url, {
    method: 'GET',
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8'
    },
    signal
  }, fetchImpl)
  if (res.status === 403 || res.status === 429 || !res.ok) {
    return { ok: false, query, results: [], error: `备用检索不可用（HTTP ${res.status}）` }
  }
  const html = await res.text()
  if (isBlockedHtml(html)) {
    return { ok: false, query, results: [], error: '备用检索触发访问限制，已停止' }
  }
  const results = parseDuckDuckGoHtml(html, limit)
  return { ok: results.length > 0, query, results, ...(results.length ? {} : { error: '未检索到相关网页' }) }
}

/** Runs built-in web search (Exa with DuckDuckGo fallback). */
async function runWebSearch ({ query, limit = 5, signal, fetchImpl }) {
  const q = String(query || '').trim()
  if (!q) return { ok: false, query: '', results: [], error: '请提供搜索关键词' }
  const maxItems = Math.max(1, Math.min(MAX_RESULTS, Number(limit) || 5))

  try {
    const primary = await searchExaMcp({ query: q, limit: maxItems, signal, fetchImpl })
    if (primary.ok && primary.results.length > 0) return primary
  } catch {}

  try {
    const backup = await searchDuckDuckGo({ query: q, limit: maxItems, signal, fetchImpl })
    if (backup.ok && backup.results.length > 0) return backup
  } catch {}

  return {
    ok: false,
    query: q,
    results: [],
    error: '联网搜索暂时不可用，请检查网络连接后重试'
  }
}

// ─── Webpage reader ────────────────────────────────────────────────────────

function extractReadableHtml (html) {
  const titleMatch = String(html || '').match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  const title = titleMatch ? stripTags(titleMatch[1]) : ''
  const cleaned = String(html || '')
    .replace(/<(script|style|noscript|svg|iframe|nav|header|footer|aside|form)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|h[1-6]|li|tr|blockquote|section|article|br)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
  const text = decodeEntities(cleaned)
    .replace(/[ \t\r]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return { title, text }
}

async function readWebpage ({ url, signal, fetchImpl, lookupImpl }) {
  let safeUrl
  try {
    safeUrl = await assertSafePublicUrl(url, lookupImpl)
  } catch (err) {
    return { ok: false, url: String(url || ''), error: err?.message || '非法网址' }
  }
  try {
    const res = await fetchWithTimeout(safeUrl, {
      method: 'GET',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8'
      },
      redirect: 'follow',
      signal
    }, fetchImpl)
    if (res.url && res.url !== safeUrl) {
      await assertSafePublicUrl(res.url, lookupImpl)
    }
    if (res.status === 403 || res.status === 429) {
      return { ok: false, url: safeUrl, error: `目标网页拒绝访问（HTTP ${res.status}）` }
    }
    if (!res.ok) {
      return { ok: false, url: safeUrl, error: `读取网页失败（HTTP ${res.status}）` }
    }
    const contentType = String(res.headers?.get?.('content-type') || '').toLowerCase()
    if (contentType && !/(text\/html|text\/plain|application\/xhtml\+xml)/.test(contentType)) {
      return { ok: false, url: safeUrl, error: `不支持的网页内容类型（${contentType.split(';')[0]}）` }
    }
    const raw = (await res.text()).slice(0, MAX_PAGE_BYTES)
    if (isBlockedHtml(raw)) {
      return { ok: false, url: safeUrl, error: '目标网页存在访问验证，已停止读取' }
    }
    const { title, text } = contentType.includes('text/plain')
      ? { title: siteNameOf(safeUrl), text: raw.trim() }
      : extractReadableHtml(raw)
    if (!text) {
      return { ok: false, url: safeUrl, error: '网页中未提取到可读正文' }
    }
    const truncated = text.length > MAX_PAGE_TEXT_CHARS
      ? `${text.slice(0, MAX_PAGE_TEXT_CHARS)}…（正文过长已截断）`
      : text
    return {
      ok: true,
      url: res.url || safeUrl,
      title: title || siteNameOf(safeUrl),
      siteName: siteNameOf(res.url || safeUrl),
      content: truncated
    }
  } catch (err) {
    return { ok: false, url: safeUrl, error: `读取网页失败：${err?.message || '网络超时'}` }
  }
}

module.exports = {
  MAX_READ_PAGES_PER_TURN,
  supportsNativeSearchRoute,
  assertSafePublicUrl,
  isPrivateIp,
  parseExaMcpText,
  parseDuckDuckGoHtml,
  extractReadableHtml,
  runWebSearch,
  readWebpage
}
