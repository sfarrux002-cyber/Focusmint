// Copies the MediaPipe Tasks Vision WASM runtime into /public so the pose
// model runs fully self-hosted (no third-party CDN, version always in sync).
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const dest = join(root, 'public', 'mediapipe', 'wasm');

if (!existsSync(src)) {
  console.warn('[focusmint] @mediapipe/tasks-vision not installed yet; skipping WASM copy.');
  process.exit(0);
}
mkdirSync(dest, { recursive: true });
for (const file of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
  const target = join(dest, file);
  if (!existsSync(target)) cpSync(join(src, file), target);
}
console.log('[focusmint] MediaPipe WASM runtime ready in public/mediapipe/wasm');
