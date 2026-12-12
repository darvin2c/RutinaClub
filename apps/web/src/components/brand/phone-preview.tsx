import { brandPalette } from "@easygym/shared"
import {
  CameraIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  DumbbellIcon,
  FlameIcon,
  HomeIcon,
  PlayIcon,
  TrendingUpIcon,
  UtensilsIcon,
} from "lucide-react"
import type { CSSProperties } from "react"
import { initials } from "@/lib/format"

const GRAYS = {
  light: { bg: "#f8f8f8", surface: "#ffffff", border: "#e7e7e7", text: "#181818", muted: "#545454", track: "#ededed" },
  dark: { bg: "#111111", surface: "#1e1e1e", border: "#303030", text: "#f4f4f4", muted: "#a2a2a2", track: "#303030" },
}

const WEEK = [
  { d: "L", state: "done" },
  { d: "M", state: "today" },
  { d: "M", state: "" },
  { d: "J", state: "" },
  { d: "V", state: "" },
  { d: "S", state: "" },
  { d: "D", state: "" },
] as const

/** Imita la pantalla Hoy de la app del cliente con la paleta y el fondo elegidos. */
export function PhonePreview({
  color,
  theme,
  orgName,
  logoUrl,
}: {
  color: string
  theme: "light" | "dark"
  orgName: string
  logoUrl: string | null
}) {
  const palette = brandPalette(color)
  const t = theme === "dark" ? palette.dark : palette.light
  const g = GRAYS[theme]
  const today = new Date()
  const monday = new Date(today)
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7))
  const kcal = 1450
  const goal = 2000
  const circ = 2 * Math.PI * 38
  const card: CSSProperties = { background: g.surface, border: `1px solid ${g.border}` }

  return (
    <div
      className="flex h-[780px] w-[360px] max-w-full flex-col overflow-hidden rounded-[44px] border-[10px] border-[#181818] font-sans shadow-[0_24px_48px_rgba(0,0,0,0.16)] dark:shadow-[0_0_0_1px_rgba(255,255,255,0.14),0_24px_48px_rgba(0,0,0,0.5)]"
      style={{ background: g.bg, color: g.text }}
      role="img"
      aria-label={`Vista previa de la app de tus clientes, fondo ${theme === "dark" ? "oscuro" : "claro"}`}
    >
      <div className="flex flex-1 flex-col gap-3.5 overflow-hidden px-4 pt-4">
        <div className="flex items-center justify-between gap-2.5">
          <span className="flex h-12 items-center gap-2.5 rounded-full pr-3.5 pl-1.5" style={card}>
            {logoUrl ? (
              <img
                src={logoUrl}
                alt=""
                data-testid="preview-logo"
                className="size-9 rounded-full bg-white object-contain"
              />
            ) : (
              <span
                className="flex size-9 items-center justify-center rounded-full font-bold text-[13px]"
                style={{ background: t.fill, color: t.fillForeground }}
              >
                {initials(orgName || "Gym")}
              </span>
            )}
            <span className="flex flex-col leading-tight">
              <span className="max-w-[150px] truncate font-semibold text-sm">{orgName || "Tu gym"}</span>
              <span className="text-[11px]" style={{ color: g.muted }}>
                Tu organización
              </span>
            </span>
            <ChevronDownIcon className="size-4" />
          </span>
        </div>

        <div className="flex items-end justify-between">
          <div className="flex flex-col gap-0.5">
            <span className="text-[13px]" style={{ color: g.muted }}>
              {today.toLocaleDateString("es-PE", { weekday: "long", day: "numeric", month: "long" })}
            </span>
            <span className="font-bold text-[28px] tracking-tight">Hola, Lucía</span>
          </div>
          <span
            className="flex h-8 items-center gap-1.5 rounded-full px-3 font-bold text-[13px]"
            style={{ background: t.soft, color: t.softForeground }}
          >
            <FlameIcon className="size-3.5" />
            12 días
          </span>
        </div>

        <div className="grid grid-cols-7 gap-1.5 rounded-[18px] px-2 py-2.5" style={card}>
          {WEEK.map((w, i) => {
            const date = new Date(monday)
            date.setDate(monday.getDate() + i)
            const isToday = w.state === "today"
            return (
              <div
                key={`${w.d}-${date.getDate()}`}
                className="flex flex-col items-center gap-1.5 rounded-xl py-1.5"
                style={{ background: isToday ? t.fill : "transparent" }}
              >
                <span className="font-semibold text-[11px]" style={{ color: isToday ? t.fillForeground : g.muted }}>
                  {w.d}
                </span>
                <span className="font-bold text-[15px]" style={{ color: isToday ? t.fillForeground : g.text }}>
                  {date.getDate()}
                </span>
                <span
                  className="size-1.5 rounded-full"
                  style={{ background: w.state === "done" ? t.primary : isToday ? t.fillForeground : "transparent" }}
                />
              </div>
            )
          })}
        </div>

        <section
          className="flex flex-col gap-3 rounded-3xl p-5"
          style={{ background: t.fill, color: t.fillForeground }}
        >
          <div className="flex items-center justify-between">
            <span className="font-bold text-[11px] uppercase tracking-wider opacity-90">Entrenamiento de hoy</span>
            <span
              className="rounded-xl px-2.5 py-1 font-semibold text-[11px]"
              style={{ background: "rgba(127,127,127,0.22)" }}
            >
              Semana 3 de 8
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="font-bold text-[26px] leading-tight tracking-tight">Pierna · Día 1</span>
            <span className="text-[13px] opacity-90">6 ejercicios · 55 min · con Diego</span>
          </div>
          <span
            className="flex h-12 items-center justify-center gap-2 rounded-2xl font-bold text-[15px]"
            style={{ background: t.fillForeground, color: t.fill }}
          >
            <PlayIcon className="size-4" fill="currentColor" />
            Empezar entrenamiento
          </span>
        </section>

        <section className="flex flex-col gap-3 rounded-3xl p-4" style={card}>
          <div className="flex items-center gap-4">
            <svg width="88" height="88" viewBox="0 0 92 92" aria-hidden className="shrink-0">
              <title>Calorías de hoy</title>
              <circle cx="46" cy="46" r="38" fill="none" stroke={g.track} strokeWidth="10" />
              <circle
                cx="46"
                cy="46"
                r="38"
                fill="none"
                stroke={t.primary}
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={`${(kcal / goal) * circ} ${circ}`}
                transform="rotate(-90 46 46)"
              />
              <text x="46" y="46" textAnchor="middle" fontSize="17" fontWeight="700" fill={g.text}>
                1,450
              </text>
              <text x="46" y="61" textAnchor="middle" fontSize="10" fill={g.muted}>
                de 2,000
              </text>
            </svg>
            <div className="flex flex-1 flex-col gap-2">
              <div className="flex items-baseline justify-between">
                <span className="font-bold text-sm">Dieta de hoy</span>
                <span className="text-[11px]" style={{ color: g.muted }}>
                  quedan 550 kcal
                </span>
              </div>
              {[
                ["Proteína", "92 / 140 g", 66],
                ["Carbohidratos", "160 / 220 g", 73],
                ["Grasas", "41 / 60 g", 68],
              ].map(([name, val, pct]) => (
                <div key={name} className="flex flex-col gap-0.5">
                  <div className="flex justify-between text-[11px]">
                    <span style={{ color: g.muted }}>{name}</span>
                    <span className="font-semibold">{val}</span>
                  </div>
                  <div className="h-1.5 rounded-full" style={{ background: g.track }}>
                    <div className="h-1.5 rounded-full" style={{ width: `${pct}%`, background: t.primary }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
          <span
            className="flex h-12 items-center justify-center gap-2 rounded-2xl font-bold text-sm"
            style={{ background: t.soft, color: t.softForeground }}
          >
            <CameraIcon className="size-5" />
            Foto del plato
          </span>
        </section>

        <section className="flex items-center gap-3 rounded-[20px] px-3.5 py-3" style={card}>
          <span
            className="flex size-10 shrink-0 items-center justify-center rounded-xl"
            style={{ background: t.soft, color: t.softForeground }}
          >
            <TrendingUpIcon className="size-5" />
          </span>
          <span className="flex flex-1 flex-col">
            <span className="font-semibold text-sm">Check-in semanal</span>
            <span className="text-xs" style={{ color: g.muted }}>
              Peso, medidas y fotos
            </span>
          </span>
          <ChevronRightIcon className="size-4" style={{ color: g.muted }} />
        </section>
      </div>
      <nav
        className="grid h-[72px] shrink-0 grid-cols-4 px-2"
        style={{ background: g.surface, borderTop: `1px solid ${g.border}` }}
      >
        {[
          { icon: HomeIcon, label: "Hoy", active: true },
          { icon: DumbbellIcon, label: "Entreno" },
          { icon: UtensilsIcon, label: "Dieta" },
          { icon: TrendingUpIcon, label: "Progreso" },
        ].map(({ icon: Icon, label, active }) => (
          <span
            key={label}
            className="flex flex-col items-center justify-center gap-1 text-[11px]"
            style={{ color: active ? t.softForeground : g.muted, fontWeight: active ? 700 : 400 }}
          >
            <span
              className="flex h-[30px] w-14 items-center justify-center rounded-full"
              style={{ background: active ? t.soft : "transparent" }}
            >
              <Icon className="size-5" />
            </span>
            {label}
          </span>
        ))}
      </nav>
    </div>
  )
}
