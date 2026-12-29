import React from 'react'
import { createRoot } from 'react-dom/client'

import { EarCheckPage } from './EarCheckPage'
import '../lab.css'
import './earCheck.css'

const container = document.getElementById('root')
if (!container) throw new Error('The ear check page has no #root element')

createRoot(container).render(
  <React.StrictMode>
    <EarCheckPage />
  </React.StrictMode>,
)
