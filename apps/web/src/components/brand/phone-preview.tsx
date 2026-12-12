import { brandPalette } from "@easygym/shared"
import {
  ArrowRightIcon,
  ArrowRightLeftIcon,
  BellIcon,
  ChevronDownIcon,
  DumbbellIcon,
  FlameIcon,
  HomeIcon,
  MessageSquareIcon,
  PlayIcon,
  TimerIcon,
  TrendingUpIcon,
  UtensilsIcon,
} from "lucide-react"
import type { CSSProperties } from "react"
import { initials } from "@/lib/format"

/**
 * Lo que muestra la vista previa: la pantalla Hoy de la app del cliente tal como está hoy (pulido B,
 * docs/app-ia/pulido/b/cliente-hoy-412.jpg). Cuando la app cambie, se actualiza aquí y en `PhonePreview`.
 */
export const PREVIEW_TODAY = {
  client: { name: "Lucía", initials: "LF" },
  streakDays: 6,
  workout: {
    name: "Torso 2",
    minutes: 23,
    professional: "Karla Mendoza",
    rows: [
      { name: "Press inclinado con mancuernas", dose: "3×8–10" },
      { name: "Jalón al pecho", dose: "3×8–10" },
      { name: "Elevaciones laterales con mancuernas", dose: "3×12–15" },
    ],
    more: 1,
  },
  review: { title: "¿Cómo te va con Karla?", text: "Tu reseña ayuda a otros a elegir." },
  tabs: [
    { icon: HomeIcon, label: "Hoy" },
    { icon: DumbbellIcon, label: "Entreno" },
    { icon: UtensilsIcon, label: "Comer" },
    { icon: TrendingUpIcon, label: "Progreso" },
    { icon: MessageSquareIcon, label: "Mensajes" },
  ],
} as const

const GRAYS = {
  light: { bg: "#f6f5f4", surface: "#ffffff", border: "#ebe9e7", text: "#16181d", muted: "#5b5f66", ink: "#1d2026" },
  dark: { bg: "#121316", surface: "#1d1f24", border: "#2c2f36", text: "#f4f4f5", muted: "#a3a6ad", ink: "#2a2e36" },
}

const DAYS = ["L", "M", "M", "J", "V", "S", "D"]

/** Imita la pantalla Hoy de la app del cliente con el color, el logo y el fondo elegidos. */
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
  const t = theme === "dark" ? brandPalette(color).dark : brandPalette(color).light
  const g = GRAYS[theme]
  // Sobre el color va letra blanca en negrita; en un color muy claro, la tinta que da la paleta.
  const onFill = t.fillForeground
  const whiteInk = onFill.toLowerCase() === "#ffffff"
  const today = new Date()
  const monday = new Date(today)
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7))
  const todayIndex = (today.getDay() + 6) % 7
  const card: CSSProperties = { background: g.surface, border: `1px solid ${g.border}` }
  const veil = whiteInk ? "rgba(255,255,255,0.2)" : "rgba(0,0,0,0.08)"
  const w = PREVIEW_TODAY.workout

  return (
    <div
      className="relative flex h-[780px] w-[360px] max-w-full flex-col overflow-hidden rounded-[44px] border-[10px] border-[#181818] font-sans shadow-[0_24px_48px_rgba(0,0,0,0.16)] dark:shadow-[0_0_0_1px_rgba(255,255,255,0.14),0_24px_48px_rgba(0,0,0,0.5)]"
      style={{
        background: `linear-gradient(180deg, color-mix(in srgb, ${t.fill} ${theme === "dark" ? 10 : 9}%, ${g.bg}) 0%, ${g.bg} 34%)`,
        color: g.text,
      }}
      role="img"
      aria-label={`Vista previa de la app de tus clientes, fondo ${theme === "dark" ? "oscuro" : "claro"}`}
      data-testid="phone-preview"
    >
      <div className="flex flex-1 flex-col gap-3.5 overflow-hidden px-3.5 pt-4">
        {/* Espacio, avisos y perfil. */}
        <div className="flex items-center justify-between gap-2">
          <span className="flex h-11 min-w-0 items-center gap-2 rounded-full pr-3 pl-1.5" style={card}>
            {logoUrl ? (
              <img
                src={logoUrl}
                alt=""
                data-testid="preview-logo"
                className="size-8 shrink-0 rounded-full bg-white object-contain"
              />
            ) : (
              <span
                className="flex size-8 shrink-0 items-center justify-center rounded-full font-bold text-[12px]"
                style={{ background: t.fill, color: onFill }}
              >
                {initials(orgName || "Gym")}
              </span>
            )}
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="max-w-[130px] truncate font-bold text-[13px]">{orgName || "Tu gym"}</span>
              <span className="text-[10px]" style={{ color: g.muted }}>
                Tu espacio
              </span>
            </span>
            <ChevronDownIcon className="size-3.5 shrink-0" />
          </span>
          <span className="flex items-center gap-2">
            <span className="flex size-10 items-center justify-center rounded-full" style={card}>
              <BellIcon className="size-4" />
            </span>
            <span
              className="flex size-10 items-center justify-center rounded-full font-bold text-[13px]"
              style={{ background: t.fill, color: onFill }}
            >
              {PREVIEW_TODAY.client.initials}
            </span>
          </span>
        </div>

        <div className="flex items-end justify-between gap-2">
          <div className="flex flex-col gap-0.5">
            <span className="font-semibold text-[10.5px] uppercase tracking-[0.08em]" style={{ color: g.muted }}>
              {today.toLocaleDateString("es-PE", { weekday: "long", day: "numeric", month: "long" })}
            </span>
            <span className="font-bold font-marca text-[27px] leading-none tracking-tight">
              Hola, {PREVIEW_TODAY.client.name}
            </span>
          </div>
          <span className="flex h-9 items-center gap-1 rounded-full px-3 text-[12px]" style={card}>
            <FlameIcon className="size-4 text-[#ff7a00]" fill="#ffb020" />
            <b className="text-[14px]">{PREVIEW_TODAY.streakDays}</b>
            <span style={{ color: g.muted }}>días</span>
          </span>
        </div>

        {/* La semana: hoy relleno con el color. */}
        <div className="grid grid-cols-7 gap-1">
          {DAYS.map((d, i) => {
            const date = new Date(monday)
            date.setDate(monday.getDate() + i)
            const isToday = i === todayIndex
            return (
              <span
                key={`${d}-${date.getDate()}`}
                className="flex flex-col items-center gap-0.5 rounded-xl pt-1.5 pb-2"
                style={isToday ? { background: t.fill, color: onFill } : card}
              >
                <span className="font-semibold text-[9.5px]" style={{ color: isToday ? onFill : g.muted }}>
                  {d}
                </span>
                <span className="font-bold text-[14px]">{date.getDate()}</span>
                <span
                  className="size-1 rounded-full"
                  style={{ background: i === 0 && !isToday ? t.primary : "transparent" }}
                />
              </span>
            )
          })}
        </div>

        {/* Hoy toca: el entrenamiento del día sobre el color del gym. */}
        <section
          className="flex flex-col gap-3 rounded-[28px] px-4 pt-4 pb-4"
          style={{
            background: `linear-gradient(150deg, color-mix(in srgb, ${t.fill} 86%, white) 0%, ${t.fill} 48%, color-mix(in srgb, ${t.fill} 88%, black) 100%)`,
            color: onFill,
            boxShadow: `0 10px 24px color-mix(in srgb, ${t.fill} 28%, transparent)`,
          }}
          aria-label="Hoy toca"
        >
          <div className="flex items-center justify-between">
            <span
              className="rounded-lg px-2 py-1 font-bold text-[9.5px] tracking-[0.08em]"
              style={{ background: veil }}
            >
              HOY TOCA
            </span>
            <span
              className="flex items-center gap-1 rounded-lg px-2 py-1 font-bold text-[10px]"
              style={{ background: veil }}
            >
              <TimerIcon className="size-3" />
              {w.minutes} min
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="font-bold font-marca text-[34px] leading-none tracking-tight">{w.name}</span>
            <span className="font-medium text-[12px]">
              {w.rows.length + w.more} ejercicios · con {w.professional}
            </span>
          </div>
          <ol className="flex flex-col gap-1.5">
            {w.rows.map((r, i) => (
              <li key={r.name} className="flex items-center gap-2.5">
                <span
                  className="flex size-5 shrink-0 items-center justify-center rounded-full font-bold text-[10px]"
                  style={{ background: veil }}
                >
                  {i + 1}
                </span>
                <span className="flex-1 font-semibold text-[12.5px] leading-tight">{r.name}</span>
                <span className="font-bold text-[11px]">{r.dose}</span>
              </li>
            ))}
            <li className="pl-[30px] font-medium text-[11px]">+{w.more} más</li>
          </ol>
          <span
            className="flex h-12 items-center gap-2.5 rounded-2xl pr-4 pl-1.5 font-bold text-[14px]"
            style={{ background: whiteInk ? "#ffffff" : g.ink, color: whiteInk ? t.fill : "#ffffff" }}
          >
            <span
              className="flex size-9 items-center justify-center rounded-full"
              style={{ background: whiteInk ? t.fill : "#ffffff", color: whiteInk ? onFill : g.ink }}
            >
              <PlayIcon className="size-4" fill="currentColor" />
            </span>
            <span className="flex-1">Empezar entrenamiento</span>
            <ArrowRightIcon className="size-4" />
          </span>
          <span
            className="flex h-11 items-center justify-center gap-2 rounded-2xl font-bold text-[13px]"
            style={
              whiteInk
                ? { background: `color-mix(in srgb, ${g.ink} 88%, transparent)`, color: "#ffffff" }
                : { background: "rgba(255,255,255,0.55)", color: onFill }
            }
          >
            <ArrowRightLeftIcon className="size-4" />
            Pedir un cambio
          </span>
        </section>

        <section className="flex items-center gap-3 rounded-[22px] px-4 py-3" style={card}>
          <span className="flex flex-1 flex-col gap-0.5">
            <span className="font-bold text-[13.5px]">{PREVIEW_TODAY.review.title}</span>
            <span className="text-[11px]" style={{ color: g.muted }}>
              {PREVIEW_TODAY.review.text}
            </span>
          </span>
          <span
            className="rounded-xl px-3.5 py-2.5 font-bold text-[13px]"
            style={{ background: t.fill, color: onFill }}
          >
            Puntuar
          </span>
        </section>
      </div>

      {/* Barra flotante: la pestaña activa, rellena con el color y letra en negrita. */}
      <nav
        className="absolute inset-x-2.5 bottom-2.5 grid h-[62px] grid-cols-5 items-center gap-0.5 rounded-[26px] px-1.5"
        style={{ ...card, boxShadow: "0 8px 20px rgba(0,0,0,0.12)" }}
        aria-label="Pestañas de la app"
      >
        {PREVIEW_TODAY.tabs.map(({ icon: Icon, label }, i) => {
          const active = i === 0
          return (
            <span
              key={label}
              className="flex h-[50px] flex-col items-center justify-center gap-0.5 rounded-[20px] text-[10px]"
              style={
                active ? { background: t.fill, color: onFill, fontWeight: 700 } : { color: g.muted, fontWeight: 500 }
              }
            >
              <Icon className="size-[18px]" />
              {label}
            </span>
          )
        })}
      </nav>
    </div>
  )
}
