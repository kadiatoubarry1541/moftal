// Parcours clés dans un vrai navigateur (taille téléphone), avec un vrai serveur et une
// base de TEST — jamais la base en ligne : DATABASE_URL est vidée exprès.
//   1. npm run build --prefix frontend   (avec VITE_API_URL=http://localhost:5002)
//   2. DB_NAME=… DB_USER=… DB_PASSWORD=… npm test --prefix tests/parcours
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  timeout: 45000,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: { ...devices['Pixel 5'], baseURL: 'http://localhost:5173', locale: 'fr-FR', screenshot: 'only-on-failure', serviceWorkers: 'block', actionTimeout: 8000 },
  webServer: [
    {
      command: 'node src/server.js', cwd: '../../backend', url: 'http://localhost:5002/api/health', timeout: 90000,
      env: { ...process.env, NODE_ENV: 'production', PORT: '5002', DATABASE_URL: '', JWT_SECRET: 'secret-de-test-uniquement-jamais-en-ligne', DISABLE_IA_AUTO_START: 'true', TURNSTILE_SECRET_KEY: '' },
    },
    { command: 'npx vite preview --port 5173 --strictPort', cwd: '../../frontend', url: 'http://localhost:5173', timeout: 30000 },
  ],
});
