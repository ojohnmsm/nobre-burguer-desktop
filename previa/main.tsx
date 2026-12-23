import ReactDOM from 'react-dom/client'
import { instalarApiFalsa } from './api'
import '../src/index.css'

/**
 * Prévia de navegador do app da cozinha, com `window.api` de mentira.
 * NÃO entra no pacote: mora fora de `src/`, e o electron-vite e o
 * vite.android.config.ts só empacotam `src/`. Uso:
 *   npx vite --config vite.previa.config.ts   (porta 3120)
 *   http://localhost:3120/?cenario=doze,ifood-parado&android=1
 */
if (new URLSearchParams(location.search).get('android')) document.documentElement.classList.add('plataforma-android')
instalarApiFalsa()
const { default: App } = await import('../src/App')
ReactDOM.createRoot(document.getElementById('root')!).render(<App />)
