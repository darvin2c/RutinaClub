import { chromium } from "playwright-core"

const out = process.argv[2],
  tag = process.argv[3]
const b = await chromium.launch({ channel: "chrome" })
for (const [name, scheme, w, h] of [
  ["d-oscuro", "dark", 1440, 900],
  ["d-claro", "light", 1440, 900],
  ["m-claro", "light", 390, 844],
]) {
  const p = await b.newPage({ viewport: { width: w, height: h }, colorScheme: scheme, reducedMotion: "reduce" })
  await p.goto("http://127.0.0.1:4329" + (process.argv[4] || "/"), { waitUntil: "networkidle" })
  for (let y = 0; y < 12000; y += 600) {
    await p.evaluate((v) => window.scrollTo(0, v), y)
    await p.waitForTimeout(120)
  }
  await p.evaluate(() => window.scrollTo(0, 0))
  await p.waitForTimeout(500)
  await p.screenshot({ path: `${out}/${tag}-${name}.png`, fullPage: true })
  await p.close()
}
await b.close()
