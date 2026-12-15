// Movimiento del sitio: menú, entradas, la demo del héroe (con pausa), el teléfono fijado, cifras y la marca.
// Todo lo que se ve sin script ya está en su estado final; con movimiento reducido nada corre en bucle.

const reducido = matchMedia("(prefers-reduced-motion: reduce)")

/* ---------- menú ---------- */
const nav = document.querySelector<HTMLElement>("[data-nav]")
const toggle = document.querySelector<HTMLButtonElement>("[data-nav-toggle]")
toggle?.addEventListener("click", () => {
  const abierto = nav?.classList.toggle("is-open") ?? false
  toggle.setAttribute("aria-expanded", String(abierto))
})
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && nav?.classList.contains("is-open")) {
    nav.classList.remove("is-open")
    toggle?.setAttribute("aria-expanded", "false")
    toggle?.focus()
  }
})
/* ---------- submenú de Funciones: flecha o mouse lo abren; Escape, salir o tocar afuera lo cierran ---------- */
for (const g of document.querySelectorAll<HTMLElement>("[data-sub]")) {
  const btn = g.querySelector<HTMLButtonElement>("[data-sub-btn]")
  let t = 0
  const abrir = (si: boolean) => {
    window.clearTimeout(t)
    g.classList.toggle("is-sub", si)
    btn?.setAttribute("aria-expanded", String(si))
  }
  btn?.addEventListener("click", () => abrir(!g.classList.contains("is-sub")))
  const fino = matchMedia("(hover: hover) and (pointer: fine) and (min-width: 60.001rem)")
  g.addEventListener("pointerenter", () => fino.matches && abrir(true))
  g.addEventListener("pointerleave", () => {
    if (fino.matches) t = window.setTimeout(() => abrir(false), 160)
  })
  g.addEventListener("focusout", (e) => {
    if (!g.contains(e.relatedTarget as Node)) abrir(false)
  })
  g.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && g.classList.contains("is-sub")) {
      e.stopPropagation()
      abrir(false)
      btn?.focus()
    }
  })
  document.addEventListener("click", (e) => {
    if (!g.contains(e.target as Node)) abrir(false)
  })
}
if (nav?.classList.contains("nav--campo")) {
  const heroe = document.querySelector(".heroe")
  if (!heroe) nav.classList.remove("nav--campo")
  if (heroe) {
    new IntersectionObserver(([e]) => nav.classList.toggle("is-scrolled", !e.isIntersecting), {
      rootMargin: "-80px 0px 0px 0px",
    }).observe(heroe)
  }
}

/* ---------- una vez al entrar ---------- */
const unaVez = (sel: string, fn: (el: HTMLElement) => void, margen = "0px 0px -15% 0px") => {
  const io = new IntersectionObserver(
    (es) =>
      es.forEach((e) => {
        if (!e.isIntersecting) return
        fn(e.target as HTMLElement)
        io.unobserve(e.target)
      }),
    { rootMargin: margen },
  )
  for (const el of document.querySelectorAll<HTMLElement>(sel)) io.observe(el)
}
unaVez("[data-reveal]", (el) => el.classList.add("is-in"))

/* ---------- cifras que cuentan (solo las reales del catálogo y los ejemplos de la app) ---------- */
const contar = (el: HTMLElement) => {
  const fin = Number(el.dataset.cuenta)
  if (!fin || reducido.matches) return
  // arranca con el anillo de la dieta (200 ms de espera, 1400 ms) para que ambos lleguen juntos
  window.setTimeout(() => {
    const t0 = performance.now()
    const dur = 1400
    const paso = (t: number) => {
      const p = Math.min(1, (t - t0) / dur)
      el.textContent = String(Math.round(fin * (1 - (1 - p) ** 4)))
      if (p < 1) requestAnimationFrame(paso)
    }
    requestAnimationFrame(paso)
  }, 200)
}
// con script y movimiento, las cifras parten de cero (sin script se ve la cifra final)
if (!reducido.matches) for (const el of document.querySelectorAll<HTMLElement>("[data-cuenta]")) el.textContent = "0"
unaVez(
  "[data-on]",
  (el) => {
    el.classList.add("is-on")
    const plato = el.querySelector<HTMLElement>(".plato")
    if (plato) plato.style.setProperty("--scan-h", `${Math.round(plato.offsetHeight * 0.74)}px`)
    for (const c of el.querySelectorAll<HTMLElement>("[data-cuenta]")) contar(c)
  },
  "0px",
)

/* ---------- bucles con pausa (patrón Hallmark: fuera de pantalla, hover, foco, botón) ---------- */
type Bucle = { correr: () => void; parar: () => void }
const bucle = (el: HTMLElement, b: Bucle) => {
  const btn = el.querySelector<HTMLButtonElement>("[data-loop-toggle]")
  const s = { visto: false, hover: false, foco: false, pausado: false }
  let corriendo = false
  const sync = () => {
    const run = s.visto && !s.hover && !s.foco && !s.pausado && !reducido.matches
    if (run === corriendo) return
    corriendo = run
    el.classList.toggle("is-running", run)
    run ? b.correr() : b.parar()
  }
  new IntersectionObserver(([e]) => {
    s.visto = e.isIntersecting
    sync()
  }).observe(el)
  el.addEventListener("pointerenter", () => {
    s.hover = true
    sync()
  })
  el.addEventListener("pointerleave", () => {
    s.hover = false
    sync()
  })
  // el botón de pausa vive dentro del bucle: su foco no cuenta como pausa
  el.addEventListener("focusin", (e) => {
    if (e.target === btn) return
    s.foco = true
    sync()
  })
  el.addEventListener("focusout", (e) => {
    if (e.target === btn) return
    s.foco = false
    sync()
  })
  btn?.addEventListener("click", () => {
    s.pausado = !s.pausado
    btn.textContent = s.pausado ? "Reanudar" : "Pausar"
    btn.setAttribute("aria-pressed", String(s.pausado))
    if (!s.pausado) {
      s.hover = false
      s.foco = false
    }
    sync()
  })
  reducido.addEventListener("change", sync)
}

/* ---------- la demo del héroe: la rutina se arma sola ---------- */
const demo = document.querySelector<HTMLElement>("[data-demo]")
if (demo) {
  const pasos: [string, number][] = [
    ["pedir", 2900],
    ["armando", 1100],
    ["borrador", 2300],
    ["cambio", 2800],
    ["asignado", 3000],
  ]
  // sin script o con movimiento reducido queda "cambio" (todo a la vista); con movimiento, empieza por pedir
  let i = -1
  if (!reducido.matches) {
    demo.dataset.paso = "pedir"
    i = 0
  }
  let timer = 0
  let resta = pasos[0][1] + 900 // la primera vuelta espera la entrada del héroe
  let desde = 0
  const siguiente = () => {
    i = (i + 1) % pasos.length
    demo.dataset.paso = pasos[i][0]
    programar(pasos[i][1])
  }
  const programar = (ms: number) => {
    window.clearTimeout(timer)
    resta = ms
    desde = performance.now()
    timer = window.setTimeout(siguiente, ms)
  }
  bucle(demo, {
    correr: () => {
      if (i === -1) {
        i = 0
        demo.dataset.paso = "pedir"
        resta = pasos[0][1]
      }
      programar(resta)
    },
    parar: () => {
      window.clearTimeout(timer)
      if (reducido.matches) {
        i = -1
        demo.dataset.paso = "cambio"
        return
      }
      resta = Math.max(300, resta - (performance.now() - desde))
    },
  })
}

/* ---------- la IA vigila: el teléfono fijado sigue al paso que está en pantalla ---------- */
const vigila = document.querySelector<HTMLElement>("[data-vigila]")
if (vigila) {
  const fig = vigila.querySelector<HTMLElement>("[data-momento-actual]")
  const items = [...vigila.querySelectorAll<HTMLElement>("[data-momento]")]
  items[0]?.classList.add("is-actual")
  // el primer momento espera a que se vea el teléfono, para que su animación no corra fuera de pantalla
  if (fig) {
    fig.dataset.momentoActual = ""
    const primera = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return
        if (!fig.dataset.momentoActual) fig.dataset.momentoActual = "ajuste"
        primera.disconnect()
      },
      { threshold: 0.5 },
    )
    primera.observe(fig)
  }
  const movil = matchMedia("(max-width: 60rem)").matches
  const io = new IntersectionObserver(
    (es) => {
      for (const e of es) {
        if (!e.isIntersecting || !fig) continue
        const m = (e.target as HTMLElement).dataset.momento ?? ""
        if (fig.dataset.momentoActual === m) continue
        fig.dataset.momentoActual = m
        for (const it of items) it.classList.toggle("is-actual", it === e.target)
      }
    },
    { rootMargin: movil ? "-65% 0px -25% 0px" : "-45% 0px -45% 0px" },
  )
  for (const it of items) io.observe(it)
}

/* ---------- un ciclo de estados con la pausa del bucle ---------- */
const ciclo = (el: HTMLElement, poner: (v: string) => void, pasos: [string, number][]) => {
  let i = 0
  let timer = 0
  // el primer cambio llega enseguida: quien lo mira ve que se mueve sin esperar
  let resta = Math.min(900, pasos[0][1])
  let desde = 0
  let fijo = false
  const programar = (ms: number) => {
    window.clearTimeout(timer)
    resta = ms
    desde = performance.now()
    timer = window.setTimeout(siguiente, ms)
  }
  const siguiente = () => {
    i = (i + 1) % pasos.length
    poner(pasos[i][0])
    programar(pasos[i][1])
  }
  bucle(el, {
    correr: () => {
      if (!fijo) programar(resta)
    },
    parar: () => {
      window.clearTimeout(timer)
      resta = Math.max(300, resta - (performance.now() - desde))
    },
  })
  return {
    fijar: () => {
      fijo = true
      window.clearTimeout(timer)
    },
  }
}

/* ---------- la app del cliente cambia de marca ---------- */
const demosMarca = new Map<string, (v: string) => void>()
for (const el of document.querySelectorAll<HTMLElement>("[data-marca-demo]")) {
  const botones = [...el.querySelectorAll<HTMLButtonElement>("[data-elige]")]
  const ids = (el.dataset.ids ?? "").split(" ")
  const poner = (v: string) => {
    if (el.dataset.m === v) return
    el.dataset.m = v
    for (const b of botones) {
      const si = b.dataset.elige === v
      b.setAttribute("aria-checked", String(si))
      b.tabIndex = si ? 0 : -1
    }
    for (const x of el.querySelectorAll<HTMLElement>(".mx"))
      x.classList.toggle("is-on", x.classList.contains(`mx--${v}`))
    el.classList.remove("is-cambio")
    void el.offsetWidth
    el.classList.add("is-cambio")
  }
  if (el.id) demosMarca.set(el.id, poner)
  for (const b of botones) b.tabIndex = b.getAttribute("aria-checked") === "true" ? 0 : -1
  const c =
    el.dataset.auto === "no"
      ? { fijar: () => {} }
      : ciclo(
          el,
          poner,
          ids.map((id, n) => [id, n === ids.length - 1 ? 2400 : 2000] as [string, number]),
        )
  botones.forEach((b, n) => {
    b.addEventListener("click", () => {
      c.fijar()
      poner(b.dataset.elige ?? ids[0])
    })
    b.addEventListener("keydown", (e) => {
      const d =
        e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0
      if (!d) return
      e.preventDefault()
      const sig = botones[(n + d + botones.length) % botones.length]
      c.fijar()
      poner(sig.dataset.elige ?? ids[0])
      sig.focus()
    })
  })
}

/* ---------- «Tu espacio»: tocar un color cambia la app del cliente de al lado ---------- */
for (const el of document.querySelectorAll<HTMLElement>("[data-espacio]")) {
  const botones = [...el.querySelectorAll<HTMLButtonElement>("[data-color]")]
  const app = demosMarca.get(el.dataset.controla ?? "")
  const poner = (v: string) => {
    el.dataset.c = v
    for (const b of botones) {
      const si = b.dataset.color === v
      b.setAttribute("aria-checked", String(si))
      b.tabIndex = si ? 0 : -1
    }
    app?.(v)
  }
  const orden = ["verde", "morado", "rosado", "grafito", "naranja", "azul"]
  const c = ciclo(
    el,
    poner,
    ["azul", ...orden.slice(0, -1)].map((v) => [v, 1800] as [string, number]),
  )
  botones.forEach((b, n) => {
    b.addEventListener("click", () => {
      c.fijar()
      poner(b.dataset.color ?? "azul")
    })
    b.addEventListener("keydown", (e) => {
      const d =
        e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0
      if (!d) return
      e.preventDefault()
      const sig = botones[(n + d + botones.length) % botones.length]
      c.fijar()
      poner(sig.dataset.color ?? "azul")
      sig.focus()
    })
  })
}

/* ---------- la foto del plato: la cámara mira y sube el resultado ---------- */
for (const el of document.querySelectorAll<HTMLElement>("[data-escaneo]")) {
  if (reducido.matches) continue
  el.dataset.e = "mirando"
  ciclo(
    el,
    (v) => {
      el.dataset.e = v
    },
    [
      ["mirando", 1400],
      ["resultado", 3400],
    ],
  )
}

/* ---------- dos capturas que se relevan ---------- */
for (const el of document.querySelectorAll<HTMLElement>("[data-pila]")) {
  if (reducido.matches) continue
  el.dataset.i = "0"
  ciclo(
    el,
    (v) => {
      el.dataset.i = v
    },
    [
      ["0", 2000],
      ["1", 2400],
    ],
  )
}

/* ---------- el recorrido: el paso en pantalla elige la captura ---------- */
for (const el of document.querySelectorAll<HTMLElement>("[data-relato]")) {
  const items = [...el.querySelectorAll<HTMLElement>("[data-i]")]
  const imgs = [...el.querySelectorAll<HTMLElement>(".rel__img")]
  const movil = matchMedia("(max-width: 60rem)").matches
  const io = new IntersectionObserver(
    (es) => {
      for (const e of es) {
        if (!e.isIntersecting) continue
        const n = Number((e.target as HTMLElement).dataset.i)
        for (const [k, im] of imgs.entries()) im.classList.toggle("is-visto", k <= n)
        for (const it of items) it.classList.toggle("is-actual", it === e.target)
      }
    },
    { rootMargin: movil ? "-65% 0px -25% 0px" : "-45% 0px -45% 0px" },
  )
  for (const it of items) io.observe(it)
}

/* ---------- la app se construye a 360 dp y se escala al ancho del teléfono ---------- */
for (const t of document.querySelectorAll<HTMLElement>(".tel")) {
  const p = t.querySelector<HTMLElement>(".tel__pantalla")
  if (!p) continue
  new ResizeObserver(() => t.style.setProperty("--k", String(p.clientWidth / 360))).observe(p)
}

/* ---------- entradas de títulos y listas de las páginas internas ---------- */
for (const el of document.querySelectorAll<HTMLElement>(
  ".bloque__texto, .faq h2, .funciones-grupo h2, .faq--grupo h2, .caminos h2, .caminos__lista, .indice ul",
))
  el.dataset.entra = ""
unaVez("[data-entra]", (el) => el.classList.add("is-on"))

/* ---------- filtros del catálogo: se marca uno a la vez ---------- */
for (const el of document.querySelectorAll<HTMLElement>(".chips[aria-label]")) {
  const items = [...el.querySelectorAll("li")]
  let i = 0
  let t = 0
  bucle(el, {
    correr: () => {
      t = window.setInterval(() => {
        for (const [j, li] of items.entries()) li.classList.toggle("is-marcado", j === i)
        i = (i + 1) % items.length
      }, 1600)
    },
    parar: () => window.clearInterval(t),
  })
}

/* ---------- teléfonos con la app grabada ---------- */
// Crear con IA en pantalla ancha: cada paso del scroll reproduce su tramo del video y se detiene.
const pasos = document.querySelector<HTMLElement>("[data-pasos]")
const pasosActivos = !!pasos && matchMedia("(min-width: 60.001rem)").matches
if (pasos && pasosActivos) {
  const v = pasos.querySelector<HTMLVideoElement>("video[data-video]")
  const items = [...pasos.querySelectorAll<HTMLElement>("[data-tramo]")]
  const marcas = [...pasos.querySelectorAll<HTMLElement>("[data-marca]")]
  if (v) {
    v.loop = false
    v.preload = "auto"
    let fin = 0
    let actual = -1
    const ir = (i: number) => {
      if (i === actual || i < 0) return
      actual = i
      for (const [j, el] of items.entries()) el.classList.toggle("is-activo", j === i)
      for (const [j, el] of marcas.entries()) el.classList.toggle("is-activo", j === i)
      const [a = 0, b = 0] = (items[i]?.dataset.tramo ?? "0,0").split(",").map(Number)
      fin = b
      if (reducido.matches) {
        v.currentTime = Math.max(a, b - 0.1)
        return
      }
      v.currentTime = a
      v.play().catch(() => {})
    }
    v.addEventListener("timeupdate", () => {
      if (v.currentTime >= fin) v.pause()
    })
    const io = new IntersectionObserver(
      (es) => {
        for (const e of es) if (e.isIntersecting) ir(items.indexOf(e.target as HTMLElement))
      },
      { rootMargin: "-45% 0px -45% 0px" },
    )
    for (const el of items) io.observe(el)
  }
}
// Los demás: arrancan solos al verse, en bucle; se pausan fuera de pantalla o con el botón.
for (const v of document.querySelectorAll<HTMLVideoElement>("video[data-video]")) {
  if (pasosActivos && v.closest("[data-pasos]")) continue
  const btn = v.closest(".tel, .panel-cap")?.querySelector<HTMLButtonElement>("[data-video-toggle]")
  let visto = false
  // con «reducir movimiento» no arranca solo: muestra el resultado y se reproduce a pedido
  let pausado = reducido.matches
  if (pausado && v.dataset.fin) v.poster = v.dataset.fin
  const pintar = () => {
    if (!btn) return
    btn.textContent = pausado ? "Reproducir" : "Pausar"
    btn.setAttribute("aria-pressed", String(pausado))
  }
  const sync = () => {
    if (visto && !pausado) {
      v.preload = "auto"
      v.play().catch(() => {})
    } else v.pause()
  }
  const alternar = () => {
    pausado = !pausado
    pintar()
    sync()
  }
  pintar()
  new IntersectionObserver(
    ([e]) => {
      visto = !!e?.isIntersecting
      sync()
    },
    { threshold: 0.35 },
  ).observe(v)
  btn?.addEventListener("click", alternar)
  v.addEventListener("click", alternar)
}

/* ---------- capturas fijas en grupo: se recorren en el orden del flujo, una a la vez ---------- */
for (const g of document.querySelectorAll<HTMLElement>(".phones, .duo, .telefonos")) {
  const tels = [...g.querySelectorAll<HTMLElement>(":scope > .tel")]
  if (tels.length < 2 || g.querySelector("video")) continue
  g.classList.add("is-secuencia")
  let i = 0
  let t = 0
  const marcar = () => {
    for (const [j, el] of tels.entries()) el.classList.toggle("is-actual", j === i)
  }
  marcar()
  bucle(g, {
    correr: () => {
      t = window.setInterval(() => {
        i = (i + 1) % tels.length
        marcar()
      }, 1800)
    },
    parar: () => window.clearInterval(t),
  })
}
