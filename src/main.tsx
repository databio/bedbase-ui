import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import init from '@databio/gtars';
import './app.css';
import 'devicon/devicon.min.css';
import { App } from './pages/app';
import { watchForVisitor } from './lib/visitor';

watchForVisitor();

// Initialize gtars WASM before React mounts
await init();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
