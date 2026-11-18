import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const apiPort = Number(process.env.DEV_API_PORT || 18000);
const proxy = { "/functions/v1/app": `http://127.0.0.1:${apiPort}` };

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  server: { host: "127.0.0.1", port: 15173, strictPort: true, proxy },
  preview: { host: "127.0.0.1", port: 15173, strictPort: true, proxy },
  build: { outDir: "dist" },
});
