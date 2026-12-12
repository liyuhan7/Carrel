import { registerHooks } from 'node:module'

// Resolve the renderer's extensionless imports in Node, without loading the PDF worker.
const hooks = registerHooks({
  resolve (name, context, next) {
    if (name === './lib/pdf') {
      return { shortCircuit: true, url: 'data:text/javascript,export const loadPdf=null, dropPdf=null, extractPageTexts=null, renderPageImage=null' }
    }
    if (name === './shared/services') name += '/index'
    if (name.startsWith('.') && !name.endsWith('.ts') && context.parentURL?.endsWith('.ts')) name += '.ts'
    return next(name, context)
  }
})

async function loadRenderer () {
  try {
    const { useStore, textCache } = await import('../../src/store.ts')
    const { getIndexRuntime, openSearchResult } = await import('../../src/index/runtime.ts')
    return { useStore, textCache, getIndexRuntime, openSearchResult }
  } finally {
    hooks.deregister()
  }
}

export const { useStore, textCache, getIndexRuntime, openSearchResult } = await loadRenderer()
