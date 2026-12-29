import { createRoot } from 'react-dom/client'
import App from './App'
import { initTheme } from './lib/theme'
import './styles.css'
import './themes.css'

initTheme()
createRoot(document.getElementById('root') as HTMLElement).render(<App />)
