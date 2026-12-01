import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// 使用相对 base，方便把 dist/ 放到任意静态目录或直接用本地静态服务器打开
export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    target: 'es2020',
    sourcemap: false,
  },
})
