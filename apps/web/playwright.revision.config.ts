import { defineConfig, devices } from "@playwright/test"

/** Capturas de revisión (docs/revision). Contra la API real con la semilla demo: pnpm revision */
export default defineConfig({
  testDir: "./e2e/revision",
  workers: 1,
  timeout: 30 * 60_000,
  reporter: "list",
  use: { baseURL: "http://localhost:3000", locale: "es-PE", timezoneId: "America/Lima" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "pnpm exec vite --port 3000 --strictPort",
    url: "http://localhost:3000",
    reuseExistingServer: true,
    env: { VITE_MOCK: "0" },
  },
})
