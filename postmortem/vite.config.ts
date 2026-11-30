import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // The workshop's worker (`src/game/workshop/`) runs the map generator from the repo's tools, outside the site's folder.
  // Scratch and screenshots (postmortem/.tmp, .shots; browsers' profiles land there too) are no source to watch.
  server: { fs: { allow: ['.', '../tools/mapgen'] }, watch: { ignored: ['**/.tmp/**', '**/.shots/**'] } },
  worker: { format: 'es' },
});
