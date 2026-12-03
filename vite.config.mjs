import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// GitHub Pages 部署於 /<repo>/ 子路徑；以 VITE_BASE 覆寫（預設相對路徑）。
// __QINGBAO_BROWSER__：整個後端在瀏覽器內執行並直接呼叫 Claude API；設 VITE_QINGBAO_BROWSER=0 可回到原本機伺服器模式。
export default defineConfig({
  base: process.env.VITE_BASE || "./",
  define: { "globalThis.__QINGBAO_BROWSER__": JSON.stringify(process.env.VITE_QINGBAO_BROWSER !== "0") },
  plugins: [react()],
  build: { sourcemap: false },
});
