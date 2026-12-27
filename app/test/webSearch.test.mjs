import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { assembleContext } from '../src/lib/contextEngine.ts'
import { describeModel, supportsTools } from '../src/lib/providers.ts'

const require = createRequire(import.meta.url)
const {
  assertSafePublicUrl,
  extractReadableHtml,
  isPrivateIp,
  parseDuckDuckGoHtml,
  parseExaMcpText,
  readWebpage,
  runWebSearch,
  supportsNativeSearchRoute
} = require('../electron/webSearch.cjs')

test('supportsNativeSearchRoute enables native search only on official first-party endpoints', () => {
  assert.equal(
    supportsNativeSearchRoute({ protocol: 'openai-responses', baseUrl: 'https://api.openai.com/v1' }),
    'openai'
  )
  assert.equal(
    supportsNativeSearchRoute({ protocol: 'anthropic-messages', baseUrl: 'https://api.anthropic.com' }),
    'anthropic'
  )
  assert.equal(
    supportsNativeSearchRoute({ protocol: 'google-generate-content', baseUrl: 'https://generativelanguage.googleapis.com' }, false),
    'google'
  )
  // Gemini disallows combining native googleSearch with custom function tools.
  assert.equal(
    supportsNativeSearchRoute({ protocol: 'google-generate-content', baseUrl: 'https://generativelanguage.googleapis.com' }, true),
    null
  )
  // Third-party proxies, Codex subscription backend, and OpenAI-compatible gateways fall back to built-in search.
  assert.equal(
    supportsNativeSearchRoute({ protocol: 'openai-responses', baseUrl: 'https://chatgpt.com/backend-api/codex' }),
    null
  )
  assert.equal(
    supportsNativeSearchRoute({ protocol: 'anthropic-messages', baseUrl: 'https://api.lkeap.cloud.tencent.com/anthropic' }),
    null
  )
  assert.equal(
    supportsNativeSearchRoute({ protocol: 'openai-chat', baseUrl: 'https://opencode.ai/zen/go/v1' }),
    null
  )
})

test('SSRF guard blocks localhost, private IPs, file URLs, and private DNS resolutions', async () => {
  assert.equal(isPrivateIp('127.0.0.1'), true)
  assert.equal(isPrivateIp('10.0.0.8'), true)
  assert.equal(isPrivateIp('192.168.1.5'), true)
  assert.equal(isPrivateIp('169.254.169.254'), true)
  assert.equal(isPrivateIp('::1'), true)
  assert.equal(isPrivateIp('8.8.8.8'), false)

  await assert.rejects(() => assertSafePublicUrl('http://localhost:3000/secret'))
  await assert.rejects(() => assertSafePublicUrl('http://127.0.0.1/admin'))
  await assert.rejects(() => assertSafePublicUrl('file:///etc/passwd'))
  await assert.rejects(() =>
    assertSafePublicUrl('https://internal.example.com', async () => [{ address: '10.20.30.40', family: 4 }])
  )

  const ok = await assertSafePublicUrl('https://example.org/article', async () => [{ address: '93.184.216.34', family: 4 }])
  assert.equal(ok, 'https://example.org/article')
})

test('parseExaMcpText and parseDuckDuckGoHtml extract clean results and unwrap uddg links', () => {
  const exa = parseExaMcpText(
    'Title: Doc A\nURL: https://a.example/1\nPublished: 2025-02-10T00:00:00Z\nHighlights:\n<p>Hello &amp; world</p>\nTitle: Doc B\nURL: https://b.example/2\nPublished: N/A\nText:\nSecond body',
    5
  )
  assert.equal(exa.length, 2)
  assert.equal(exa[0].snippet, 'Hello & world')
  assert.equal(exa[0].publishedDate, '2025-02-10')
  assert.equal(exa[1].url, 'https://b.example/2')

  const ddgHtml = `
    <div class="result results_links">
      <div class="result__body">
        <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fnngroup.com%2Farticles%2Ften-usability-heuristics%2F">10 Usability Heuristics</a>
        <a class="result__snippet">Jakob Nielsen's 10 general principles for interaction design.</a>
      </div>
    </div>
  `
  const ddgRes = parseDuckDuckGoHtml(ddgHtml, 5)
  assert.equal(ddgRes.length, 1)
  assert.equal(ddgRes[0].url, 'https://nngroup.com/articles/ten-usability-heuristics/')
  assert.equal(ddgRes[0].siteName, 'nngroup.com')
})

test('runWebSearch uses zero-config Exa primary and falls back to DuckDuckGo on 429', async () => {
  const mockFetch = async (url) => {
    if (url.includes('mcp.exa.ai')) {
      return {
        ok: true,
        status: 200,
        text: async () => `event: message\ndata: ${JSON.stringify({
          result: {
            content: [{
              type: 'text',
              text: 'Title: 10 Usability Heuristics - NN/G\nURL: https://www.nngroup.com/articles/ten-usability-heuristics/\nPublished: 2024-01-30T00:00:00.000Z\nHighlights:\nJakob Nielsen ten general principles for interaction design.'
            }]
          }
        })}\n`
      }
    }
    if (url.includes('duckduckgo.com')) {
      return {
        ok: true,
        status: 200,
        text: async () => `<div class="result"><div class="result__body"><a class="result__a" href="https://example.org/hci">HCI Guide</a><a class="result__snippet">Overview of HCI methods.</a></div></div>`
      }
    }
    throw new Error(`Unexpected URL: ${url}`)
  }

  const primary = await runWebSearch({ query: 'HCI', fetchImpl: mockFetch })
  assert.equal(primary.ok, true)
  assert.equal(primary.results[0].url, 'https://www.nngroup.com/articles/ten-usability-heuristics/')

  const fallback = await runWebSearch({
    query: 'HCI',
    fetchImpl: async (url) => {
      if (url.includes('mcp.exa.ai')) return { ok: false, status: 429, text: async () => 'Rate limited' }
      return mockFetch(url)
    }
  })
  assert.equal(fallback.ok, true)
  assert.equal(fallback.results[0].url, 'https://example.org/hci')
})

test('readWebpage extracts readable text and refuses CAPTCHA walls', async () => {
  const pubLookup = async () => [{ address: '93.184.216.34', family: 4 }]
  const html = `<html><head><title>HCI &amp; Design</title><style>.x{color:red}</style></head>
    <body><nav>Menu</nav><main><h1>菲茨定律</h1><p>时间与距离宽度比成对数关系。</p></main><script>alert(1)</script></body></html>`
  const extracted = extractReadableHtml(html)
  assert.equal(extracted.title, 'HCI & Design')
  assert.ok(extracted.text.includes('菲茨定律'))
  assert.ok(!extracted.text.includes('alert(1)'))
  assert.ok(!extracted.text.includes('Menu'))

  const okRes = await readWebpage({
    url: 'https://example.org/fitts',
    lookupImpl: pubLookup,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      url: 'https://example.org/fitts',
      headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }),
      text: async () => html
    })
  })
  assert.equal(okRes.ok, true)
  assert.ok(okRes.content.includes('对数关系'))

  const blocked = await readWebpage({
    url: 'https://example.org/gated',
    lookupImpl: pubLookup,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      url: 'https://example.org/gated',
      headers: new Headers({ 'content-type': 'text/html' }),
      text: async () => '<html><body>Please verify you are human - cf-turnstile</body></html>'
    })
  })
  assert.equal(blocked.ok, false)
  assert.ok(blocked.error.includes('验证'))
})

test('assembleContext includes web search guidance without leaking meta-rules', () => {
  const doc = { id: 'f1', name: '第1讲.pdf', pages: ['人机交互导论页面正文。'] }
  const on = assembleContext({
    activeFile: doc,
    page: 1,
    scope: 'page',
    scopedFiles: [doc],
    history: [],
    question: '最新的 WCAG 2.2 标准新增了哪些准则？',
    webSearchCapable: true,
    enableWebSearch: true
  })
  assert.equal(on.webSearchEnabled, true)
  assert.equal(on.receipt.webSearchEnabled, true)
  assert.ok(on.system.includes('联网搜索工具'))
  assert.ok(on.system.includes('不要在回复中复述'))
  assert.ok(!on.system.includes('自然区分于课程资料'))
  assert.ok(String(on.messages[on.messages.length - 1].content).includes('当前日期：'))

  const off = assembleContext({
    activeFile: doc,
    page: 1,
    scope: 'page',
    scopedFiles: [doc],
    history: [],
    question: '本页讲了什么？',
    webSearchCapable: true,
    enableWebSearch: false
  })
  assert.equal(off.webSearchEnabled, false)
  assert.match(off.system, /可自然补充通用知识/)
  assert.doesNotMatch(off.system, /联网搜索工具|资料不足时直接说明/)

  // Custom / discovered models without static catalog capabilities still support tools.
  const customConn = {
    id: 'custom-1',
    presetId: 'custom',
    name: 'OpenCode Go',
    protocol: 'openai-chat',
    baseUrl: 'https://opencode.ai/zen/go/v1',
    authMethod: 'api-key',
    enabledModelIds: ['deepseek-v4.1-flash']
  }
  const customModel = describeModel(customConn, 'deepseek-v4.1-flash')
  assert.equal(supportsTools(customModel), true)
})
