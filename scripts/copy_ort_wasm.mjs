import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(root, 'node_modules', 'onnxruntime-web', 'dist');
const outDir = path.join(root, 'public', 'ort');

if (!fs.existsSync(srcDir)) {
  console.warn('onnxruntime-web/dist not found, skipping WASM copy.');
  process.exit(0);
}

fs.mkdirSync(outDir, { recursive: true });
let copied = 0;
for (const file of fs.readdirSync(srcDir)) {
  if (
    file.startsWith('ort-wasm-simd-threaded') &&
    (file.endsWith('.wasm') || file.endsWith('.mjs'))
  ) {
    fs.copyFileSync(path.join(srcDir, file), path.join(outDir, file));
    copied += 1;
  }
}
console.log(`Copied ${copied} ONNX Runtime Web WASM/MJS files to public/ort/`);
