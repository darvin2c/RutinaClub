// Rutina Club: modo claro/oscuro, pestañas del panel y la foto del plato fija al costado.
const root = document.documentElement

const toggle = document.querySelector("[data-mode-toggle]")
if (toggle) {
  const isDark = () =>
    root.dataset.mode ? root.dataset.mode === "dark" : matchMedia("(prefers-color-scheme: dark)").matches
  const paint = () => {
    const dark = isDark()
    toggle.setAttribute("aria-pressed", String(dark))
    toggle.textContent = dark ? "Modo claro" : "Modo oscuro"
  }
  toggle.addEventListener("click", () => {
    const next = isDark() ? "light" : "dark"
    root.dataset.mode = next
    try {
      localStorage.setItem("modo", next)
    } catch {}
    paint()
  })
  paint()
}

for (const box of document.querySelectorAll("[data-switch]")) {
  const tabs = [...box.querySelectorAll('[role="tab"]')]
  const select = (tab, focus) => {
    for (const t of tabs) {
      const on = t === tab
      t.setAttribute("aria-selected", String(on))
      t.tabIndex = on ? 0 : -1
      const panel = document.getElementById(t.getAttribute("aria-controls"))
      if (panel) panel.hidden = !on
    }
    if (focus) tab.focus()
  }
  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => select(tab, false))
    tab.addEventListener("keydown", (e) => {
      const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0
      if (e.key === "Home") select(tabs[0], true)
      else if (e.key === "End") select(tabs[tabs.length - 1], true)
      else if (step) select(tabs[(i + step + tabs.length) % tabs.length], true)
      else return
      e.preventDefault()
    })
  })
  select(tabs.find((t) => t.getAttribute("aria-selected") === "true") ?? tabs[0], false)
}

const stage = document.querySelector(".pinned__stage")
if (stage && "IntersectionObserver" in window) {
  const shots = [...stage.querySelectorAll("[data-step]")]
  const steps = [...document.querySelectorAll(".pinned__steps > li")]
  const show = (n) => {
    shots.forEach((s, i) => {
      s.classList.toggle("is-on", i === n)
    })
  }
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) if (e.isIntersecting) show(steps.indexOf(e.target))
    },
    { rootMargin: "-45% 0px -45% 0px" },
  )
  for (const s of steps) io.observe(s)
}
