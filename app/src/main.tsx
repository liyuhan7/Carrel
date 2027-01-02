import { createRoot } from 'react-dom/client'

const root = createRoot(document.getElementById('root') as HTMLElement)
const isPrintView = new URLSearchParams(window.location.search).get('print') === '1'

if (isPrintView) {
  void import('./notes/PrintNoteView').then(({ PrintNoteView }) => {
    root.render(<PrintNoteView />)
  })
} else {
  void (async () => {
    await import('./styles.css')
    await import('./themes.css')
    const [{ default: App }, { initTheme }] = await Promise.all([
      import('./App'),
      import('./lib/theme')
    ])
    initTheme()
    root.render(<App />)
  })()
}
