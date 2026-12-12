import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { applyDefaultAppearance } from './lib/appearance';
import './index.css';

applyDefaultAppearance();

const container = document.getElementById('root');
if (!container) throw new Error('Mmails root element is missing');

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
