import { defineConfig } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

// Synthetic non-silent 48kHz mono input; no recorded voice or external service.
const mediaDirectory = resolve('node_modules/.cache/interviewpilot-media');
mkdirSync(mediaDirectory, { recursive: true });
const wav = Buffer.alloc(44 + 48000 * 2 * 2);
wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(48000, 24); wav.writeUInt32LE(96000, 28);
wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36);
wav.writeUInt32LE(wav.length - 44, 40);
for (let i = 0; i < 96000; i++) wav.writeInt16LE(Math.round(Math.sin(i * Math.PI * 2 * 220 / 48000) * 12000), 44 + i * 2);
const audioPath = resolve(mediaDirectory, 'microphone.wav');
writeFileSync(audioPath, wav);
const port = Number(process.env.PLAYWRIGHT_PORT || 3106);

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    permissions: ['microphone'],
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || '/usr/bin/chromium',
      args: ['--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${audioPath}`],
    },
    trace: 'retain-on-failure',
  },
  webServer: {
    // A missing WS fixture must fail closed on our isolated backend port,
    // never touch another application's localhost:8000 service.
    env: { VITE_WS_URL: 'ws://127.0.0.1:8119/ws/interview' },
    command: `npm run dev -- --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
  },
});
