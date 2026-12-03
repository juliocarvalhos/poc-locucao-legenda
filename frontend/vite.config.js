import { defineConfig } from 'vite';

// COOP/COEP habilitam SharedArrayBuffer → JASSUB roda multi-thread.
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

// A API e os arquivos gerados vêm do Django (backend/). Pelo proxy eles ficam na mesma origem da
// página, o que dispensa CORS e atende ao COEP.
const backend = process.env.BACKEND_URL || 'http://127.0.0.1:8000';
const proxy = { '/api': backend, '/media': backend };

export default defineConfig({
  root: 'web',
  publicDir: '../public',
  server: { headers: isolation, proxy },
  preview: { headers: isolation, proxy },
  optimizeDeps: {
    // Igual à poc-legendas: o JASSUB acha worker/wasm por import.meta.url, então fica fora da
    // pré-otimização, mas as dependências CommonJS dele precisam entrar.
    exclude: ['jassub'],
    include: ['jassub > throughput', 'jassub > rvfc-polyfill'],
  },
  worker: { format: 'es' },
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2022' },
});
