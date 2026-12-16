import { createRoot, hydrateRoot } from 'react-dom/client';
import './styles.css';
import App from './App.jsx';

const el = document.getElementById('root');
// Пре-рендерений HTML гідратується; у dev-режимі — звичайний рендер.
if (el.firstElementChild) hydrateRoot(el, <App />);
else createRoot(el).render(<App />);
