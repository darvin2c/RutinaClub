// Genera todos los archivos de la marca desde src/marca.mjs y src/logotipo.json:
// SVG del logo, PNG, favicons, imagen OG base, ícono adaptable de Android y tokens.
// Uso: pnpm --filter @easygym/brand generar   (necesita Google Chrome instalado)

import { execSync } from "node:child_process"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright-core"
import { color, forma, neutros, pares, simbolo, simboloChico, tema, tipo } from "../src/marca.mjs"

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..")
const logotipo = JSON.parse(await readFile(join(raiz, "src/logotipo.json"), "utf8"))
const escribir = async (ruta, datos) => {
  await mkdir(dirname(join(raiz, ruta)), { recursive: true })
  await writeFile(join(raiz, ruta), datos)
}
const n = (v) => Number(v.toFixed(3))

// ---------- contraste ----------
const lum = (hex) => {
  const c = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
  const l = c.map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
  return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]
}
export const contraste = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}
const tabla = []
for (const modo of ["claro", "oscuro"]) {
  for (const [t, f, min] of pares) {
    const r = contraste(tema[modo][t], tema[modo][f])
    tabla.push({
      modo,
      texto: t,
      fondo: f,
      colorTexto: tema[modo][t],
      colorFondo: tema[modo][f],
      razon: Number(r.toFixed(2)),
      minimo: min,
      pasa: r >= min,
    })
  }
}
const fallan = tabla.filter((f) => !f.pasa)
if (fallan.length) {
  console.error("Pares que no pasan AA:", fallan)
  process.exit(1)
}

// ---------- símbolo ----------
const { caja } = simbolo
const simW = caja.x1 - caja.x0
const simH = caja.y1 - caja.y0

/** Grupo SVG del símbolo maestro. fg: la R; ac: el check. */
const gSimbolo = (fg, ac, t = "") =>
  `<g${t ? ` transform="${t}"` : ""} fill="none" stroke-width="${simbolo.trazo}" stroke-linecap="round" stroke-linejoin="round"><path d="${simbolo.r}" stroke="${fg}"/><path d="${simbolo.check}" stroke="${ac}"/></g>`

const svgSimbolo = (fg, ac, titulo = "Rutina Club") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${caja.x0} ${caja.y0} ${simW} ${simH}" role="img" aria-label="${titulo}">${gSimbolo(fg, ac)}</svg>\n`

const gChico = (fg, ac) => {
  const c = simboloChico
  return `<g fill="none" stroke-linecap="${c.extremos}" stroke-linejoin="${c.union}"><path d="${c.r.d}" stroke="${fg}" stroke-width="${c.r.trazo}"/><path d="${c.check.d}" stroke="${ac}" stroke-width="${c.check.trazo}"/></g>`
}
const svgChico = (fg, ac) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" role="img" aria-label="Rutina Club">${gChico(fg, ac)}</svg>\n`

// ---------- logotipo y combinaciones ----------
const L = logotipo
const cap = L.altoMayusculas // 660 unidades
const tintaW = L.tinta.x1 - L.tinta.x0

/** Horizontal: símbolo a 1,3 veces el alto de mayúsculas, centrado en ellas; separación 0,36 de mayúscula. */
const horizontal = () => {
  const s = (1.3 * cap) / simH
  const sep = 0.36 * cap
  const tx = -caja.x0 * s
  const ty = -cap / 2 - (caja.y0 + simH / 2) * s
  const wx = simW * s + sep - L.tinta.x0
  const top = Math.min(ty + caja.y0 * s, L.tinta.y0)
  const bottom = Math.max(ty + caja.y1 * s, L.tinta.y1)
  const w = simW * s + sep + tintaW
  return { s, tx, ty, wx, wy: 0, vb: [0, top, w, bottom - top] }
}
/** Vertical: símbolo a 2,4 veces el alto de mayúsculas, centrado sobre el logotipo; separación 0,5 de mayúscula. */
const vertical = () => {
  const s = (2.4 * cap) / simH
  const sep = 0.5 * cap
  const w = Math.max(tintaW, simW * s)
  const tx = (w - simW * s) / 2 - caja.x0 * s
  const ty = -caja.y0 * s
  const baseline = simH * s + sep - L.tinta.y0
  const wx = (w - tintaW) / 2 - L.tinta.x0
  return { s, tx, ty, wx, wy: baseline, vb: [0, 0, w, baseline + L.tinta.y1] }
}
const svgLogo = (g, fg, ac, word) => {
  const vb = g.vb.map(n).join(" ")
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" role="img" aria-label="Rutina Club">${gSimbolo(fg, ac, `translate(${n(g.tx)} ${n(g.ty)}) scale(${n(g.s)})`)}<path transform="translate(${n(g.wx)} ${n(g.wy)})" fill="${word}" d="${L.d}"/></svg>\n`
}
const svgLogotipo = (fill) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${L.tinta.x0} ${L.tinta.y0} ${tintaW} ${L.tinta.y1 - L.tinta.y0}" role="img" aria-label="Rutina Club"><path fill="${fill}" d="${L.d}"/></svg>\n`

const variantes = {
  "": [color.grafito, color.naranja, color.grafito], // sobre claro
  "-oscuro": [color.blanco, color.naranjaClaro, color.blanco], // sobre fondo oscuro
  "-sobre-naranja": [color.grafito, color.blanco, color.grafito],
  "-negro": [color.negro, color.negro, color.negro],
  "-blanco": [color.blanco, color.blanco, color.blanco],
}

await rm(join(raiz, "svg"), { recursive: true, force: true })
const svgs = {}
for (const [suf, [fg, ac, word]] of Object.entries(variantes)) {
  svgs[`simbolo${suf}`] = svgSimbolo(fg, ac)
  svgs[`logo-horizontal${suf}`] = svgLogo(horizontal(), fg, ac, word)
  svgs[`logo-vertical${suf}`] = svgLogo(vertical(), fg, ac, word)
}
svgs["simbolo-16"] = svgChico(color.grafito, color.naranja)
svgs["simbolo-16-oscuro"] = svgChico(color.blanco, color.naranjaClaro)
svgs.logotipo = svgLogotipo(color.grafito)
svgs["logotipo-blanco"] = svgLogotipo(color.blanco)
for (const [k, v] of Object.entries(svgs)) await escribir(`svg/${k}.svg`, v)

// ---------- render a PNG ----------
const navegador = await chromium.launch({ channel: "chrome" })
const pagina = await navegador.newPage()
const fuentes = {
  titulos: (await readFile(join(raiz, "fonts/BricolageGrotesque-variable.woff2"))).toString("base64"),
  texto: (await readFile(join(raiz, "fonts/Figtree-variable.woff2"))).toString("base64"),
}
const css = `@font-face{font-family:"Bricolage Grotesque";src:url(data:font/woff2;base64,${fuentes.titulos}) format("woff2");font-weight:200 800}
@font-face{font-family:"Figtree";src:url(data:font/woff2;base64,${fuentes.texto}) format("woff2");font-weight:300 900}
html,body{margin:0;background:transparent}`
/** Dibuja html en un lienzo w x h y devuelve el PNG. */
const png = async (html, w, h, fondo = false) => {
  await pagina.setViewportSize({ width: w, height: h })
  await pagina.setContent(
    `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body style="width:${w}px;height:${h}px;overflow:hidden">${html}</body></html>`,
  )
  await pagina.evaluate(() => document.fonts.ready)
  return pagina.screenshot({ omitBackground: !fondo, type: "png" })
}
const img = (svg, w, h) =>
  `<img style="display:block;width:${w}px;height:${h}px" src="data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}">`
const ratio = (svg) => {
  const [, , w, h] = svg
    .match(/viewBox="([^"]+)"/)[1]
    .split(" ")
    .map(Number)
  return w / h
}

await rm(join(raiz, "png"), { recursive: true, force: true })
for (const [k, v] of Object.entries(svgs)) {
  if (k.startsWith("simbolo-16")) continue
  const r = ratio(v)
  const anchos = k.startsWith("simbolo") ? [256, 512, 1024] : [600, 1200, 2400]
  for (const w of anchos) {
    const h = Math.round(w / r)
    await escribir(`png/${k}-${w}.png`, await png(img(v, w, h), w, h))
  }
}

// ---------- ícono de la app (fondo naranja, R grafito, check blanco) ----------
/** Ícono cuadrado: el símbolo ocupa `zona` del lado, centrado ópticamente. */
const icono = (lado, { zona = 0.62, radio = 0, fg = color.grafito, ac = color.blanco, fondo = color.naranja } = {}) => {
  const s = (lado * zona) / Math.max(simW, simH)
  const tx = lado / 2 - (caja.x0 + simW / 2) * s
  const ty = lado / 2 - (caja.y0 + simH / 2) * s
  const fondoSvg = fondo ? `<rect width="${lado}" height="${lado}" rx="${radio}" fill="${fondo}"/>` : ""
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${lado} ${lado}">${fondoSvg}${gSimbolo(fg, ac, `translate(${n(tx)} ${n(ty)}) scale(${n(s)})`)}</svg>`
}
await rm(join(raiz, "web"), { recursive: true, force: true })
await rm(join(raiz, "android"), { recursive: true, force: true })

// favicons
const favSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><style>.r{stroke:${color.grafito}}.c{stroke:${color.naranja}}@media (prefers-color-scheme:dark){.r{stroke:${color.blanco}}.c{stroke:${color.naranjaClaro}}}</style><g fill="none" stroke-linecap="butt" stroke-linejoin="miter"><path class="r" d="${simboloChico.r.d}" stroke-width="${simboloChico.r.trazo}"/><path class="c" d="${simboloChico.check.d}" stroke-width="${simboloChico.check.trazo}"/></g></svg>\n`
await escribir("web/favicon.svg", favSvg)
const icoPngs = []
for (const z of [16, 32, 48]) {
  const svg = z < 24 ? svgChico(color.grafito, color.naranja) : svgSimbolo(color.grafito, color.naranja)
  const pad = z < 24 ? 0 : Math.round(z * 0.06)
  icoPngs.push({
    z,
    data: await png(`<div style="padding:${pad}px">${img(svg, z - 2 * pad, z - 2 * pad)}</div>`, z, z),
  })
}
// .ico con imágenes PNG dentro
const cab = Buffer.alloc(6 + 16 * icoPngs.length)
cab.writeUInt16LE(0, 0)
cab.writeUInt16LE(1, 2)
cab.writeUInt16LE(icoPngs.length, 4)
let off = cab.length
icoPngs.forEach(({ z, data }, i) => {
  const e = 6 + 16 * i
  cab.writeUInt8(z, e)
  cab.writeUInt8(z, e + 1)
  cab.writeUInt16LE(1, e + 4)
  cab.writeUInt16LE(32, e + 6)
  cab.writeUInt32LE(data.length, e + 8)
  cab.writeUInt32LE(off, e + 12)
  off += data.length
})
await escribir("web/favicon.ico", Buffer.concat([cab, ...icoPngs.map((p) => p.data)]))
await escribir("web/apple-touch-icon.png", await png(img(icono(180, { zona: 0.58 }), 180, 180), 180, 180, true))
await escribir("web/icon-192.png", await png(img(icono(192, { radio: 40 }), 192, 192), 192, 192))
await escribir("web/icon-512.png", await png(img(icono(512, { radio: 108 }), 512, 512), 512, 512))
await escribir("web/icon-maskable-512.png", await png(img(icono(512, { zona: 0.5 }), 512, 512), 512, 512, true))
await escribir(
  "web/site.webmanifest",
  `${JSON.stringify(
    {
      name: "Rutina Club",
      short_name: "Rutina Club",
      icons: [
        { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
        { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
        { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
      theme_color: color.naranja,
      background_color: tema.claro.fondo,
      display: "standalone",
    },
    null,
    2,
  )}\n`,
)

// imagen OG base 1200 x 630: naranja, logo, línea de marca en blanco (seminegrita, 3,1:1)
const hz = horizontal()
const ogLogo = svgLogo(hz, color.grafito, color.blanco, color.grafito)
const ogW = 560
const ogH = Math.round(ogW / ratio(ogLogo))
await escribir(
  "web/og-base.png",
  await png(
    `<div style="width:1200px;height:630px;background:${color.naranja};position:relative;font-family:Figtree">
      <div style="position:absolute;left:80px;top:80px">${img(ogLogo, ogW, ogH)}</div>
      <p style="position:absolute;left:80px;bottom:72px;margin:0;font:600 40px/1.2 Figtree;color:${color.blanco};max-width:820px">La app de tu gym, con tu marca.</p>
      <svg viewBox="${caja.x0} ${caja.y0} ${simW} ${simH}" style="position:absolute;right:-40px;bottom:-70px;width:420px;opacity:.14">${gSimbolo(color.grafito, color.grafito)}</svg>
    </div>`,
    1200,
    630,
    true,
  ),
)

// ---------- Android: ícono adaptable, monocromo, notificación y PNG heredados ----------
// Capa de 108 dp; zona segura: círculo de 66 dp. El símbolo cabe en 46 dp.
const vd = (fg, ac, viewport, lado, conFondo = false) => {
  const s = lado / Math.max(simW, simH)
  const tx = viewport / 2 - (caja.x0 + simW / 2) * s
  const ty = viewport / 2 - (caja.y0 + simH / 2) * s
  const trazo = (d, c) =>
    `    <path android:pathData="${d}" android:strokeColor="${c}" android:strokeWidth="${simbolo.trazo}" android:strokeLineCap="round" android:strokeLineJoin="round" android:fillColor="#00000000"/>`
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- Rutina Club. Generado por packages/brand/scripts/generar.mjs; no editar a mano. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="${viewport}dp" android:height="${viewport}dp"
    android:viewportWidth="${viewport}" android:viewportHeight="${viewport}">
${conFondo ? `  <path android:pathData="M0,0h${viewport}v${viewport}h-${viewport}z" android:fillColor="${color.naranja}"/>\n` : ""}  <group android:translateX="${n(tx)}" android:translateY="${n(ty)}" android:scaleX="${n(s)}" android:scaleY="${n(s)}">
${trazo(simbolo.r, fg)}
${trazo(simbolo.check, ac)}
  </group>
</vector>
`
}
const adaptable = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background"/>
    <foreground android:drawable="@drawable/ic_launcher_foreground"/>
    <monochrome android:drawable="@drawable/ic_launcher_monochrome"/>
</adaptive-icon>
`
await escribir("android/res/drawable/ic_launcher_foreground.xml", vd(color.grafito, color.blanco, 108, 46))
await escribir("android/res/drawable/ic_launcher_monochrome.xml", vd("#FFFFFFFF", "#FFFFFFFF", 108, 46))
await escribir("android/res/drawable/ic_stat_rutina_club.xml", vd("#FFFFFFFF", "#FFFFFFFF", 24, 20))
await escribir("android/res/mipmap-anydpi-v26/ic_launcher.xml", adaptable)
await escribir("android/res/mipmap-anydpi-v26/ic_launcher_round.xml", adaptable)
await escribir(
  "android/res/values/ic_launcher_background.xml",
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${color.naranja}</color>\n</resources>\n`,
)
const densidades = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 }
for (const [d, z] of Object.entries(densidades)) {
  await escribir(`android/res/mipmap-${d}/ic_launcher.png`, await png(img(icono(z, { radio: z * 0.18 }), z, z), z, z))
  await escribir(
    `android/res/mipmap-${d}/ic_launcher_round.png`,
    await png(
      `<div style="width:${z}px;height:${z}px;border-radius:50%;overflow:hidden">${img(icono(z), z, z)}</div>`,
      z,
      z,
    ),
  )
}
await escribir("android/play-store-512.png", await png(img(icono(512), 512, 512), 512, 512, true))
// vista previa de las capas sobre las máscaras más comunes
const capas = (mascara) =>
  `<div style="width:216px;height:216px;${mascara};overflow:hidden;background:${color.naranja}">${img(icono(216, { zona: (46 / 108) * 1, fondo: null }), 216, 216)}</div>`
await escribir(
  "android/vista-previa.png",
  await png(
    `<div style="display:flex;gap:40px;padding:40px;background:#e9eaed">${capas("border-radius:50%")}${capas("border-radius:36px")}${capas("border-radius:50% 50% 50% 12px")}<div style="width:216px;height:216px;border-radius:50%;background:#2b2f37;display:grid;place-items:center">${img(icono(216, { zona: 46 / 108, fondo: null, fg: "#D9E2FF", ac: "#D9E2FF" }), 216, 216)}</div></div>`,
    1064,
    296,
    true,
  ),
)

await navegador.close()

// ---------- tokens ----------
const kebab = (k) => k.replace(/([A-Z])/g, "-$1").toLowerCase()
const lineasTema = (m) =>
  Object.entries(tema[m])
    .map(([k, v]) => `  --rc-${k}: ${v};`)
    .join("\n")
const tokensCss = `/* Rutina Club: tokens de marca. Generado por packages/brand/scripts/generar.mjs; no editar a mano. */
:root {
${Object.entries(color)
  .map(([k, v]) => `  --rc-color-${kebab(k)}: ${v};`)
  .join("\n")}
${Object.entries(neutros)
  .map(([k, v]) => `  --rc-neutro-${k}: ${v};`)
  .join("\n")}
  --rc-fuente-titulos: "${tipo.titulos.familia}", ${tipo.titulos.respaldo};
  --rc-fuente-texto: "${tipo.texto.familia}", ${tipo.texto.respaldo};
${Object.entries(tipo.escala)
  .map(([k, v]) => `  --rc-texto-${k}: ${v / 16}rem;`)
  .join("\n")}
  --rc-interlineado-titulo: ${tipo.interlineado.titulo};
  --rc-interlineado-subtitulo: ${tipo.interlineado.subtitulo};
  --rc-interlineado-texto: ${tipo.interlineado.texto};
  --rc-interletrado-display: ${tipo.interletrado.display};
  --rc-interletrado-titulo: ${tipo.interletrado.titulo};
${Object.entries(forma.radio)
  .map(([k, v]) => `  --rc-radio-${k}: ${v}px;`)
  .join("\n")}
  color-scheme: light;
${lineasTema("claro")}
}

[data-tema="oscuro"] {
  color-scheme: dark;
${lineasTema("oscuro")}
}

@media (prefers-color-scheme: dark) {
  :root:not([data-tema="claro"]) {
    color-scheme: dark;
${lineasTema("oscuro").replaceAll("\n  ", "\n    ").replace(/^ {2}/, "    ")}
  }
}
`
await escribir("tokens/tokens.css", tokensCss)

const datos = { color, neutros, tema, tipo, forma, simbolo, simboloChico }
await escribir("tokens/tokens.json", `${JSON.stringify(datos, null, 2)}\n`)
await escribir(
  "tokens/tokens.ts",
  `// Rutina Club: tokens de marca. Generado por packages/brand/scripts/generar.mjs; no editar a mano.\n\n${Object.entries(
    datos,
  )
    .map(([k, v]) => `export const ${k} = ${JSON.stringify(v, null, 2)} as const`)
    .join("\n\n")}\n`,
)

const dartColor = (hex) => `Color(0xFF${hex.slice(1).toUpperCase()})`
const camel = (k) => k.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase())
const dartTema = (m) =>
  Object.entries(tema[m])
    .map(([k, v]) => `  static const ${camel(k)} = ${dartColor(v)};`)
    .join("\n")
await escribir(
  "dart/rutina_club_marca.dart",
  `// Rutina Club: tokens de marca para Flutter.
// Generado por packages/brand/scripts/generar.mjs; no editar a mano.
// Es la marca de la plataforma (Entrar, avisos, ícono). Cada gym sigue con su propio color dentro de la app.

import 'package:flutter/painting.dart';

/// Colores base de la marca.
abstract final class RcColor {
${Object.entries(color)
  .map(([k, v]) => `  static const ${k} = ${dartColor(v)};`)
  .join("\n")}
}

/// Escala de neutros, de 950 (más oscuro) a 0 (blanco).
abstract final class RcNeutro {
${Object.entries(neutros)
  .map(([k, v]) => `  static const n${k} = ${dartColor(v)};`)
  .join("\n")}
}

/// Colores con función en modo claro.
abstract final class RcClaro {
${dartTema("claro")}
}

/// Colores con función en modo oscuro.
abstract final class RcOscuro {
${dartTema("oscuro")}
}

/// Tipografía: Bricolage Grotesque para títulos y Figtree para texto (ambas OFL).
abstract final class RcTipo {
  static const familiaTitulos = '${tipo.titulos.familia}';
  static const familiaTexto = '${tipo.texto.familia}';
${Object.entries(tipo.escala)
  .map(([k, v]) => `  static const double ${k.match(/^\d/) ? `t${k}` : k} = ${v};`)
  .join("\n")}
  static const double interlineadoTitulo = ${tipo.interlineado.titulo};
  static const double interlineadoTexto = ${tipo.interlineado.texto};
  /// Interletrado de títulos grandes, en em (multiplicar por el tamaño).
  static const double interletradoDisplay = -0.035;
}

/// Radios de esquina.
abstract final class RcRadio {
${Object.entries(forma.radio)
  .map(([k, v]) => `  static const double ${k} = ${v};`)
  .join("\n")}
}
`,
)

await escribir("tokens/contraste.json", `${JSON.stringify(tabla, null, 2)}\n`)
// deja los archivos generados con el formato del repo
execSync("pnpm exec biome format --write tokens web/site.webmanifest", { cwd: raiz, stdio: "ignore" })
console.log(`listo: ${Object.keys(svgs).length} SVG, ${tabla.length} pares de contraste (todos pasan AA)`)
