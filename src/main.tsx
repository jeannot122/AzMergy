import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { restoreLocale } from './locales'

const initialLocale = await restoreLocale()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App initialLocale={initialLocale} />
  </StrictMode>,
)
