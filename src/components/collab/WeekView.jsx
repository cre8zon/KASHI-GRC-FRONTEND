import { useEffect, useMemo, useRef, useState } from 'react'
import { Phone, Repeat, Video } from 'lucide-react'
import { cn } from '../../lib/cn'
import { callOpen, isCall, fmtTime } from './Meetings'
import { addDaysZoned, dayKey, minutesOfDay, startOfDayZoned, wallParts, zonedMoment } from '../../lib/timeZone'

/**
 * A week of meetings as a calendar: seven day columns, an hour scale, each
 * meeting placed at its time and sized by its length. Meetings that overlap
 * sit side by side. A red line marks "now" on today. Clicking an empty slot
 * offers to schedule a meeting there (onPickSlot), clicking a meeting opens it.
 *
 * weekStart: the Monday (midnight) of the week shown.
 *
 * Every day and hour here is on the person's clock (lib/timeZone), not the
 * computer's: a laptop still set to Dubai shows an India-profile calendar on
 * India time, matching the emails and reminders.
 */
const HOUR_PX = 52
const sameDay = (a, b) => dayKey(a) === dayKey(b)
const hourOf = (d) => minutesOfDay(d) / 60

/** Side-by-side lanes for overlapping meetings in one day: each gets { lane, lanes }. */
function layDay(items) {
  const sorted = [...items].sort((a, b) => a.s - b.s || b.e - a.e)
  const out = []
  let cluster = [], clusterEnd = -Infinity, laneEnds = []
  const close = () => {
    const lanes = Math.max(1, laneEnds.length)
    cluster.forEach(x => out.push({ ...x, lanes }))
    cluster = []; laneEnds = []; clusterEnd = -Infinity
  }
  for (const it of sorted) {
    if (it.s >= clusterEnd && cluster.length) close()
    let lane = laneEnds.findIndex(end => end <= it.s)
    if (lane === -1) { lane = laneEnds.length; laneEnds.push(it.e) } else laneEnds[lane] = it.e
    cluster.push({ ...it, lane })
    clusterEnd = Math.max(clusterEnd, it.e)
  }
  if (cluster.length) close()
  return out
}

export function WeekView({ weekStart, meetings = [], onOpen, onPickSlot, loading }) {
  const scroller = useRef(null)
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(t) }, [])

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDaysZoned(startOfDayZoned(weekStart), i)), [weekStart])

  // Hours shown: 07:00–21:00, widened to fit anything earlier or later.
  const { first, last, byDay } = useMemo(() => {
    let lo = 7, hi = 21
    const per = days.map(() => [])
    for (const m of meetings) {
      const s = new Date(m.startsAt)
      if (isNaN(s)) continue
      const call = isCall(m)
      let e = m.endsAt ? new Date(m.endsAt) : new Date(s.getTime() + (call ? 30 : 60) * 60e3)
      if (e <= s) e = new Date(s.getTime() + 30 * 60e3)
      const d = days.findIndex(day => sameDay(day, s))
      if (d < 0) continue
      const sh = hourOf(s)
      const eh = sameDay(s, e) ? hourOf(e) : 24
      lo = Math.min(lo, Math.floor(sh)); hi = Math.max(hi, Math.ceil(eh))
      per[d].push({ m, s: sh, e: Math.max(eh, sh + 0.42) })      // at least ~25 min tall, so the title fits
    }
    return { first: lo, last: Math.min(24, hi), byDay: per.map(layDay) }
  }, [meetings, days])

  // Open at 08:00, or an hour before now when this week is the current one.
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const today = days.find(d => sameDay(d, new Date()))
    const target = today ? Math.max(first, wallParts(new Date()).hour - 1) : Math.max(first, 8)
    el.scrollTop = (target - first) * HOUR_PX
  }, [weekStart]) // eslint-disable-line react-hooks/exhaustive-deps

  const hours = Array.from({ length: last - first }, (_, i) => first + i)
  const height = hours.length * HOUR_PX

  const pick = (day, e) => {
    if (!onPickSlot) return
    const rect = e.currentTarget.getBoundingClientRect()
    const h = first + (e.clientY - rect.top) / HOUR_PX
    const half = Math.floor(h * 2) / 2
    const p = wallParts(day)
    onPickSlot(zonedMoment(p.year, p.month, p.day, Math.floor(half), half % 1 ? 30 : 0))
  }

  return (
    <div className={cn('rounded-card border border-border glass-card overflow-hidden', loading && 'opacity-70 transition-opacity')}>
      <div className="overflow-x-auto">
        <div className="min-w-[760px]">
          {/* Day headings */}
          <div className="grid grid-cols-[52px_repeat(7,minmax(0,1fr))] border-b border-border-subtle">
            <div />
            {days.map(d => {
              const today = sameDay(d, now)
              const wd = wallParts(d).weekday
              const weekend = wd === 0 || wd === 6
              const count = byDay[days.indexOf(d)]?.length || 0
              return (
                <div key={d.toISOString()} className={cn('px-2 py-2 text-center border-l border-border-subtle', weekend && 'bg-surface-overlay/30')}>
                  <p className={cn('text-[10px] uppercase tracking-wide', today ? 'text-brand-ink font-semibold' : 'text-text-muted')}>
                    {d.toLocaleDateString(undefined, { weekday: 'short' })}
                  </p>
                  <p className={cn('mx-auto mt-0.5 w-7 h-7 rounded-full flex items-center justify-center text-sm font-semibold',
                    today ? 'bg-brand-500 text-brand-on' : 'text-text-primary')}>{wallParts(d).day}</p>
                  <p className="text-[10px] text-text-muted h-3.5">{count ? `${count} meeting${count === 1 ? '' : 's'}` : ''}</p>
                </div>
              )
            })}
          </div>

          {/* The hours */}
          <div ref={scroller} className="max-h-[620px] overflow-y-auto">
            <div className="grid grid-cols-[52px_repeat(7,minmax(0,1fr))] relative" style={{ height }}>
              <div className="relative">
                {hours.map((h, i) => (
                  <span key={h} className="absolute right-2 -translate-y-1/2 text-[10px] text-text-muted tabular-nums" style={{ top: i * HOUR_PX }}>
                    {i === 0 ? '' : `${String(h).padStart(2, '0')}:00`}
                  </span>
                ))}
              </div>
              {days.map((d, di) => {
                const today = sameDay(d, now)
                const wd = wallParts(d).weekday
                const weekend = wd === 0 || wd === 6
                const nowTop = (hourOf(now) - first) * HOUR_PX
                return (
                  <div key={d.toISOString()} onClick={(e) => { if (e.target === e.currentTarget) pick(d, e) }}
                    className={cn('relative border-l border-border-subtle', weekend && 'bg-surface-overlay/30', today && 'bg-brand-500/[0.04]',
                      onPickSlot && 'cursor-cell')}
                    title={onPickSlot ? 'Click an empty slot to schedule a meeting there' : undefined}>
                    {hours.map((h, i) => (
                      <div key={h} className="pointer-events-none absolute inset-x-0 border-t border-border-subtle" style={{ top: i * HOUR_PX }}>
                        <div className="absolute inset-x-0 border-t border-dashed border-border-subtle/60" style={{ top: HOUR_PX / 2 }} />
                      </div>
                    ))}
                    {today && nowTop >= 0 && nowTop <= height && (
                      <div className="pointer-events-none absolute inset-x-0 z-20" style={{ top: nowTop }}>
                        <div className="h-px bg-status-fail-fg" />
                        <span className="absolute -left-1 -top-1 w-2 h-2 rounded-full bg-status-fail-fg" />
                      </div>
                    )}
                    {byDay[di].map(({ m, s, e, lane, lanes }) => {
                      const live = callOpen(m) && (isCall(m) || m.liveCount)
                      const cancelled = m.status === 'CANCELLED'
                      const past = new Date(m.endsAt || m.startsAt) < now && !live
                      const top = (s - first) * HOUR_PX + 1
                      const h = Math.max(22, (e - s) * HOUR_PX - 3)
                      const short = h < 40
                      return (
                        <button key={m.id} type="button" onClick={() => onOpen(m.id)}
                          title={`${m.title} · ${fmtTime(m.startsAt)}${m.endsAt ? `–${fmtTime(m.endsAt)}` : ''}${m.workspaceName ? ` · ${m.workspaceName}` : ''}`}
                          className={cn('absolute z-10 rounded-ctl border-l-[3px] px-1.5 py-1 text-left overflow-hidden transition-shadow hover:shadow-hover hover:z-30 focus-visible:z-30',
                            live ? 'bg-status-pass-bg border-status-pass-fg text-status-pass-fg'
                              : cancelled ? 'bg-surface-overlay/60 border-border text-text-muted line-through'
                              : isCall(m) ? 'bg-surface-overlay border-text-muted text-text-secondary'
                              : 'bg-brand-500/15 border-brand-500 text-text-primary',
                            past && !cancelled && 'opacity-60')}
                          style={{ top, height: h, left: `calc(${(lane / lanes) * 100}% + 2px)`, width: `calc(${100 / lanes}% - 4px)` }}>
                          <p className={cn('text-[11px] font-semibold leading-tight truncate flex items-center gap-1', short && 'text-[10px]')}>
                            {live && <span className="w-1.5 h-1.5 rounded-full bg-status-pass-fg animate-pulse shrink-0" />}
                            {isCall(m) && <Phone size={9} className="shrink-0" />}
                            {m.repeats && <Repeat size={9} className="shrink-0 opacity-70" />}
                            <span className="truncate">{m.title}</span>
                          </p>
                          {!short && (
                            <p className="text-[10px] leading-tight truncate opacity-80 mt-0.5">
                              {fmtTime(m.startsAt)}{m.endsAt ? `–${fmtTime(m.endsAt)}` : ''}
                              {m.inApp && !isCall(m) ? <Video size={9} className="inline ml-1 -mt-px" /> : null}
                            </p>
                          )}
                        </button>
                      )
                    })}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/** The Monday (midnight, on the person's clock) of the week containing d. */
export function mondayOf(d) {
  const back = (wallParts(d).weekday + 6) % 7
  return startOfDayZoned(addDaysZoned(d, -back))
}
