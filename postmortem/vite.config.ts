import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Scratch and screenshots (postmortem/.tmp, .shots; browsers' profiles land there too) are no source to watch.
  server: { watch: { ignored: ['**/.tmp/**', '**/.shots/**'] } },
  worker: { format: 'es' },
});
