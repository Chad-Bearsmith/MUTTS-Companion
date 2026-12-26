import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import './styles.css'
import './app/sheet.css'
import './app/workspace.css'
import './library-choice.css'
import "./app/sheet-review.css"

import { applyAppearance, readAppearance } from './app/appearance'

applyAppearance(readAppearance())
const root = document.getElementById('root')
if (!root) throw new Error('Missing app root.')

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
