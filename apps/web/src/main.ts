/**
 * Entry point: mount the BotArena app into #app. Kept deliberately thin so
 * app.ts stays importable from tests (jsdom) without touching the DOM root.
 */
import './style.css';
import { createApp } from './app.js';

const root = document.getElementById('app');
if (!root) {
  throw new Error('BotArena: #app root element not found in index.html');
}

try {
  createApp({ root });
} catch (err) {
  // Last-resort guard: surface boot failures instead of a blank page.
  root.textContent = `BotArena failed to start: ${err instanceof Error ? err.message : String(err)}`;
  throw err;
}