import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/public-sans';
import './globals.css';
import { App } from './App';
import { AuthProvider } from './lib/auth';
import { DataProvider } from './lib/data';

const container = document.getElementById('root');
if (!container) throw new Error('ComplyOS could not find its root element.');
createRoot(container).render(<StrictMode><DataProvider><AuthProvider><App /></AuthProvider></DataProvider></StrictMode>);
