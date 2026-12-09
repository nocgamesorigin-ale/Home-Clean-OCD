import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Multi-file build: the game data (public/data, ~175 MB of levels, sprites, Spine, audio)
// is far too big to inline, so dist/ is index.html + assets/ + data/. Relative base so it
// works from any folder or sub-path (static hosting, file server, web view).
export default defineConfig({
  base: './',
  server: { host: '127.0.0.1', port: 5210 },
  build: { target: 'es2020', chunkSizeWarningLimit: 2000 },
  plugins: [
    {
      // public/rooms holds the full-size room art made with ChatGPT (the drop folder); the game
      // uses the prepared copies in public/data/rooms, so the originals stay out of the build
      name: 'drop-room-sources',
      apply: 'build',
      closeBundle() {
        rmSync(resolve(__dirname, 'dist/rooms'), { recursive: true, force: true });
        // public/reskin: the same for the in-level reskin art (docs/Reskin_ChatGPT.xlsx)
        rmSync(resolve(__dirname, 'dist/reskin'), { recursive: true, force: true });
        // public/newroom: the drop folder of the new living room art (docs/LivingRoom_New)
        rmSync(resolve(__dirname, 'dist/newroom'), { recursive: true, force: true });
      },
    },
  ],
});
