import { defineConfig, devices } from "@playwright/test"

/**
 * Contra la API real con la semilla demo (por defecto en http://localhost:8787):
 *   pnpm e2e
 * Contra la API simulada en el navegador (MSW), sin API:
 *   E2E_MOCK=1 pnpm e2e
 */
const mock = process.env.E2E_MOCK === "1"

export default defineConfig({
  testDir: "./e2e",
  testIgnore: ["revision/**"],
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://localhost:3000",
    locale: "es-PE",
    timezoneId: "America/Lima",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "pnpm exec vite --port 3000 --strictPort",
    url: "http://localhost:3000",
    reuseExistingServer: !process.env.CI,
    env: { VITE_MOCK: mock ? "1" : "0" },
    timeout: 120_000,
  },
})
