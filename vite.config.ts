import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 使用相對路徑 base: './'，相容 GitHub Pages 倉庫子路徑與本地預覽部署
export default defineConfig({
  base: './',
  plugins: [react()],
});
