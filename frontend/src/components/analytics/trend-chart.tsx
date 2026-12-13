"use client"

import { useEffect, useRef, useState } from "react"

export interface TrendSeries {
  key: "created" | "resolved"
  label: string
  /** A CSS color, e.g. var(--viz-series-1) */
  color: string
}

interface TrendChartProps {
  days: { day: string; created: number; resolved: number }[]
  series: TrendSeries[]
}

const HEIGHT = 240
const MARGIN = { top: 12, right: 16, bottom: 28, left: 36 }

const dayLabel = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" })
const longDayLabel = new Intl.DateTimeFormat("en", {
  weekday: "short",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
})
/** "2026-12-03" is a calendar date: format it as one, whatever the browser's zone */
const asDate = (day: string) => new Date(`${day}T00:00:00Z`)

/** A clean axis maximum and step: 0 / 5 / 10 / 15 / 20, never 0 / 7 / 14. */
function niceScale(max: number): { top: number; step: number } {
  if (max <= 4) return { top: 4, step: 1 }
  const rough = max / 4
  const magnitude = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].map((m) => m * magnitude).find((s) => s >= rough)!
  return { top: Math.ceil(max / step) * step, step }
}

/**
 * Tickets created and resolved per day. Two thin lines on one axis, a legend
 * above, and a crosshair that snaps to the nearest day and lists both values
 * (also by keyboard: focus the chart, then use the arrow keys).
 */
export function TrendChart({ days, series }: TrendChartProps) {
  const wrapper = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(640)
  const [active, setActive] = useState<number | null>(null)

  useEffect(() => {
    const element = wrapper.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, entry!.contentRect.width)))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const plotWidth = width - MARGIN.left - MARGIN.right
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom
  const max = Math.max(0, ...days.flatMap((d) => series.map((s) => d[s.key])))
  const { top, step } = niceScale(max)
  const x = (i: number) => MARGIN.left + (days.length <= 1 ? plotWidth / 2 : (i / (days.length - 1)) * plotWidth)
  const y = (value: number) => MARGIN.top + plotHeight - (value / top) * plotHeight

  const ticks = Array.from({ length: top / step + 1 }, (_, i) => i * step)
  // About six date labels, fewer when there is less than ~72px for each
  const labelCount = Math.max(2, Math.min(6, Math.floor(plotWidth / 72)))
  const every = Math.max(1, Math.ceil(days.length / labelCount))
  const dateTicks = days.map((d, i) => ({ d, i })).filter(({ i }) => i % every === 0)

  const indexAt = (clientX: number) => {
    const rect = wrapper.current!.getBoundingClientRect()
    const ratio = (clientX - rect.left - MARGIN.left) / plotWidth
    return Math.min(days.length - 1, Math.max(0, Math.round(ratio * (days.length - 1))))
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") return
    e.preventDefault()
    const last = days.length - 1
    setActive((current) => {
      const at = current ?? last
      if (e.key === "Home") return 0
      if (e.key === "End") return last
      return Math.min(last, Math.max(0, at + (e.key === "ArrowLeft" ? -1 : 1)))
    })
  }

  const point = active === null ? null : days[active]
  const tooltipLeft = active === null ? 0 : Math.min(Math.max(x(active), 80), width - 80)

  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-wrap gap-4 text-sm" aria-label="Legend">
        {series.map((s) => (
          <li key={s.key} className="flex items-center gap-2 text-[var(--viz-text-secondary)]">
            <span aria-hidden className="h-0.5 w-4 rounded-full" style={{ background: s.color }} />
            {s.label}
          </li>
        ))}
      </ul>
      <div
        ref={wrapper}
        className="relative outline-none focus-visible:ring-2 focus-visible:ring-ring/50 rounded-md"
        tabIndex={0}
        role="group"
        aria-roledescription="chart"
        aria-label={`Tickets per day, ${days.length} days. Use the arrow keys to read each day.`}
        onPointerMove={(e) => setActive(indexAt(e.clientX))}
        onPointerLeave={() => setActive(null)}
        onFocus={() => setActive((a) => a ?? days.length - 1)}
        onBlur={() => setActive(null)}
        onKeyDown={onKeyDown}
      >
        <svg width={width} height={HEIGHT} className="block overflow-visible" aria-hidden>
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={MARGIN.left}
                x2={width - MARGIN.right}
                y1={y(t)}
                y2={y(t)}
                stroke={t === 0 ? "var(--viz-axis)" : "var(--viz-grid)"}
                strokeWidth={1}
                shapeRendering="crispEdges"
              />
              <text
                x={MARGIN.left - 8}
                y={y(t)}
                dy="0.32em"
                textAnchor="end"
                className="fill-[var(--viz-text-secondary)] text-[11px] tabular-nums"
              >
                {t.toLocaleString()}
              </text>
            </g>
          ))}
          {dateTicks.map(({ d, i }) => (
            <text
              key={d.day}
              x={x(i)}
              y={HEIGHT - 8}
              textAnchor={i === 0 ? "start" : "middle"}
              className="fill-[var(--viz-text-secondary)] text-[11px]"
            >
              {dayLabel.format(asDate(d.day))}
            </text>
          ))}
          {active !== null && (
            <line
              x1={x(active)}
              x2={x(active)}
              y1={MARGIN.top}
              y2={MARGIN.top + plotHeight}
              stroke="var(--viz-axis)"
              strokeWidth={1}
              shapeRendering="crispEdges"
            />
          )}
          {series.map((s) => (
            <g key={s.key}>
              <polyline
                fill="none"
                stroke={s.color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                points={days.map((d, i) => `${x(i)},${y(d[s.key])}`).join(" ")}
              />
              {/* The latest day, or the one under the crosshair */}
              {days.length > 0 && (
                <circle
                  cx={x(active ?? days.length - 1)}
                  cy={y(days[active ?? days.length - 1]![s.key])}
                  r={4}
                  fill={s.color}
                  stroke="var(--viz-surface)"
                  strokeWidth={2}
                />
              )}
            </g>
          ))}
        </svg>
        {point && (
          <div
            className="bg-popover text-popover-foreground pointer-events-none absolute top-0 z-10 min-w-36 -translate-x-1/2 rounded-md px-3 py-2 text-xs shadow-md ring-1 ring-foreground/10"
            style={{ left: tooltipLeft }}
          >
            <p className="text-[var(--viz-text-secondary)] mb-1">{longDayLabel.format(asDate(point.day))}</p>
            {series.map((s) => (
              <p key={s.key} className="flex items-center gap-2">
                <span aria-hidden className="h-0.5 w-3 rounded-full" style={{ background: s.color }} />
                <span className="font-semibold tabular-nums">{point[s.key]}</span>
                <span className="text-[var(--viz-text-secondary)]">{s.label.toLowerCase()}</span>
              </p>
            ))}
          </div>
        )}
      </div>
      {/* Screen readers hear the day under the crosshair */}
      <p className="sr-only" aria-live="polite">
        {point
          ? `${longDayLabel.format(asDate(point.day))}: ${series.map((s) => `${point[s.key]} ${s.label.toLowerCase()}`).join(", ")}`
          : ""}
      </p>
    </div>
  )
}
