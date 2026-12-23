import { defineConfig } from 'vite';
// Göreli taban: derlenen uygulama herhangi bir alt klasörden de çalışır.
export default defineConfig({ base: './', worker: { format: 'es' }, optimizeDeps: { exclude: ['@mlightcad/libredwg-web'] }, build: { target: 'es2022', assetsInlineLimit: 0 } });
