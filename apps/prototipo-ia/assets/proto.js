// Rutina Club · prototipo. Sin módulos ni fetch: abre directo desde el disco (file://).
// - Cada pantalla es un <section class="screen" id="..."> dentro de .viewport; el #hash elige cuál se ve.
// - data-nav="pro:inicio" (o cliente:hoy, directo:hoy, b:inicio) pone la barra de abajo con la pestaña activa.
// - data-auto="otra-id" + data-ms pasa sola a la siguiente (la IA generando), salvo en modo captura.
// - ?captura muestra solo el teléfono y congela las animaciones; ?scroll=fin baja la pantalla hasta el final.
;(() => {
  const P = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/>',
    users:
      '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    msg: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-5A8 8 0 1 1 21 12Z"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5v14Z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10a7 7 0 0 1-14 0M12 17v5M8 22h8"/>',
    back: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
    right: '<path d="m9 18 6-6-6-6"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    eyeoff:
      '<path d="M9.9 4.2A10 10 0 0 1 12 4c6 0 10 8 10 8a17 17 0 0 1-2.2 3.2M6.6 6.6C3.9 8.4 2 12 2 12s4 8 10 8a9.7 9.7 0 0 0 5.4-1.6"/><path d="M14.1 14.1a3 3 0 1 1-4.2-4.2M2 2l20 20"/>',
    eye: '<path d="M2 12s4-8 10-8 10 8 10 8-4 8-10 8S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    send: '<path d="M22 2 11 13M22 2l-7 20-4-9-9-4Z"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    alert:
      '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>',
    dumbbell: '<path d="M6.5 6.5v11M17.5 6.5v11M3 9.5v5M21 9.5v5M6.5 12h11"/>',
    food: '<path d="M3 2v7c0 1.1.9 2 2 2h2a2 2 0 0 0 2-2V2M6 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>',
    trend: '<path d="m22 7-8.5 8.5-5-5L2 17"/><path d="M16 7h6v6"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    star: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1Z"/>',
    pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    wa: '<path d="M3 21l1.6-4.8A8.5 8.5 0 1 1 8 19.6Z"/><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 .8a4 4 0 0 1-1.8-1.8l.8-1-1-2Z"/>',
    more: '<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>',
    play: '<path d="M6 4l14 8-14 8Z"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5"/>',
    camera:
      '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3Z"/><circle cx="12" cy="13" r="3.5"/>',
    chart: '<path d="M3 3v18h18"/><path d="M7 16v-4M12 16V8M17 16v-7"/>',
    userplus:
      '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/>',
    heart:
      '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21.2l8.8-8.8a5.5 5.5 0 0 0 0-7.8Z"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
    swap: '<path d="M16 3l4 4-4 4M20 7H4M8 21l-4-4 4-4M4 17h16"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20"/>',
    building:
      '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01"/>',
    whistle: '<circle cx="12" cy="12" r="9"/><path d="m8.5 12 2.5 2.5 5-5"/>',
    mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 6-10 7L2 6"/>',
    lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    signal: '<path d="M2 20h.01M7 20v-4M12 20v-8M17 20V8M22 4v16"/>',
    wifi: '<path d="M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M2 9a15 15 0 0 1 20 0M12 20h.01"/>',
    battery:
      '<rect x="2" y="7" width="17" height="10" rx="2"/><path d="M22 11v2"/><rect x="4" y="9" width="11" height="6" rx="1" fill="currentColor" stroke="none"/>',
    timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/>',
    scale: '<path d="M3 7h18M6 7l-3 7a4 4 0 0 0 6 0Zm12 0-3 7a4 4 0 0 0 6 0ZM12 3v18M8 21h8"/>',
  }
  const svg = (name) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${P[name] ?? ""}</svg>`
  const iconos = (root) => {
    for (const el of root.querySelectorAll("i[data-i]")) el.outerHTML = svg(el.dataset.i)
  }

  // Barras de abajo. Los destinos son archivos del prototipo.
  const NAVS = {
    pro: [
      ["inicio", "Inicio", "home", "a.html#inicio"],
      ["clientes", "Clientes", "users", "clientes.html#lista"],
      ["crear", "Crear", "plus", "a.html#para"],
      ["mensajes", "Mensajes", "msg", "mensajes.html#bandeja"],
      ["biblioteca", "Biblioteca", "book", "a.html#biblioteca"],
    ],
    b: [
      ["inicio", "Inicio", "home", "b.html#inicio"],
      ["clientes", "Clientes", "users", "clientes.html#lista"],
      ["mensajes", "Mensajes", "msg", "mensajes.html#bandeja"],
      ["biblioteca", "Biblioteca", "book", "a.html#biblioteca"],
    ],
    cliente: [
      ["hoy", "Hoy", "home", "cliente.html#hoy"],
      ["entreno", "Entreno", "dumbbell", "cliente.html#hoy"],
      ["comer", "Comer", "food", "cliente.html#hoy"],
      ["progreso", "Progreso", "trend", "cliente.html#hoy"],
      ["mensajes", "Mensajes", "msg", "cliente.html#esperando"],
    ],
    directo: [
      ["hoy", "Hoy", "home", "directo.html#hoy"],
      ["entreno", "Entreno", "dumbbell", "directo.html#hoy"],
      ["comer", "Comer", "food", "directo.html#hoy"],
      ["pros", "Profesionales", "search", "catalogo.html#catalogo"],
      ["ia", "Entrenador", "msg", "directo.html#chat"],
    ],
  }
  const navHtml = (spec) => {
    const [tipo, activa] = spec.split(":")
    const items = NAVS[tipo] ?? []
    return `<nav class="nav" aria-label="Secciones">${items
      .map(([id, label, icon, href]) =>
        id === "crear"
          ? `<a class="nav__crear" href="${href}"${activa === id ? ' aria-current="page"' : ""}><span class="nav__bola">${svg(icon)}</span>${label}</a>`
          : `<a href="${href}"${activa === id ? ' aria-current="page"' : ""}>${svg(icon)}${label}</a>`,
      )
      .join("")}</nav>`
  }

  const params = new URLSearchParams(location.search)
  const captura = params.has("captura")
  if (captura) document.body.classList.add("captura")

  for (const screen of document.querySelectorAll(".screen[data-nav]")) {
    screen.insertAdjacentHTML("beforeend", navHtml(screen.dataset.nav))
  }
  for (const vp of document.querySelectorAll(".viewport")) {
    vp.insertAdjacentHTML(
      "afterbegin",
      `<div class="status"><span>10:24</span><span class="status__cam"></span><span class="status__ic">${svg("signal")}${svg("wifi")}${svg("battery")}</span></div><div class="gesto"></div>`,
    )
  }
  iconos(document)

  const screens = [...document.querySelectorAll(".screen")]
  let timer
  const mostrar = () => {
    const id = decodeURIComponent(location.hash.slice(1))
    const target = screens.find((s) => s.id === id) ?? screens[0]
    if (!target) return
    for (const s of screens) s.classList.toggle("is-on", s === target)
    // status y gesto en blanco sobre pantallas oscuras o naranjas
    // la barra de estado toma el fondo de lo que tiene debajo, así nada pasa por detrás de la hora
    const arriba = target.querySelector(".barra, .scroll") ?? target
    const propio = getComputedStyle(arriba).backgroundColor
    const fondo = propio === "rgba(0, 0, 0, 0)" ? getComputedStyle(target).backgroundColor : propio
    for (const el of document.querySelectorAll(".status")) {
      el.style.background = target.hasAttribute("data-sin-fondo") ? "transparent" : fondo
    }
    const claro = target.hasAttribute("data-claro")
    for (const el of document.querySelectorAll(".status")) el.classList.toggle("status--claro", claro)
    for (const el of document.querySelectorAll(".gesto")) el.classList.toggle("gesto--claro", claro)
    for (const a of document.querySelectorAll(".nota__pasos a")) {
      if (a.getAttribute("href") === `#${target.id}`) a.setAttribute("aria-current", "step")
      else a.removeAttribute("aria-current")
    }
    const sc = target.querySelector(".scroll")
    if (sc) sc.scrollTop = params.get("scroll") === "fin" ? sc.scrollHeight : 0
    clearTimeout(timer)
    if (!captura && target.dataset.auto) {
      timer = setTimeout(
        () => {
          location.hash = target.dataset.auto
        },
        Number(target.dataset.ms ?? 2600),
      )
    }
  }
  addEventListener("hashchange", mostrar)
  mostrar()

  // Chips que se prenden al tocarlos (solo lo visual: los flujos van por enlaces).
  document.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-toggle]")
    if (chip) chip.classList.toggle("is-on")
  })
})()
