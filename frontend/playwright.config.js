import { defineConfig } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const baseURL = 'http://127.0.0.1:8153';
export default defineConfig({
  testDir: './e2e',
  outputDir: join(tmpdir(), 'finsight-e2e-' + randomUUID()),
  workers: 1,
  use: { baseURL, reducedMotion: 'reduce', timezoneId: 'Asia/Kolkata' },
  timeout: 60000,
  webServer: {
    command: 'python -m uvicorn backend.main:app --host 127.0.0.1 --port 8153',
    cwd: '..',
    url: baseURL + '/api/health',
    timeout: 90000,
    env: {
      PYTHON_DOTENV_DISABLED: '1',
      MONGODB_URI: '',
      COOKIE_SECURE: 'false',
      DATABASE_URL: 'sqlite:///' + join(tmpdir(), 'fs-' + randomUUID() + '.db').replaceAll('\\', '/'),
      AUTH_SECRET: randomUUID() + randomUUID(),
      GROQ_API_KEY: '',
      OPENAI_API_KEY: '',
      GEMINI_API_KEY: '',
    },
  },
});
