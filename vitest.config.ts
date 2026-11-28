import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from 'vitest/config';

// Every shortcut a test makes goes here, never on the owner's real desktop (a test that left out its own folder once did).
const testDesktop = join(tmpdir(), 'seam-test-desktop');
mkdirSync(testDesktop, { recursive: true });

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['test/global-setup.ts'],
    environment: 'node',
    env: { SEAM_DESKTOP_DIR: testDesktop },
    testTimeout: 30_000,
    // A test file removes its throwaway apps (each a copy of dist/) when it ends; on Windows, under a full run's load, that
    // took longer than the default 10 s for five files at once (HookTimeoutError in afterAll), and passed alone.
    hookTimeout: 90_000,
  },
});
