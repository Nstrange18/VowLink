// First on purpose: the router reads the address as soon as App loads.
import './utils/forwardEventInvite'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { installImageFallback } from './utils/imageFallback'

installImageFallback()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
