/**
 * timeZone.js — the ONE place that decides whose clock the app shows.
 *
 * ── THE RULE ──────────────────────────────────────────────────────────────
 *
 * The server stores every time as an exact moment (UTC). The app shows it on
 * the person's chosen clock: their profile time zone (Settings → Profile),
 * which is filled in from the browser at first sign-in. Usually that IS the
 * computer's zone and nothing changes. It differs for someone travelling, on
 * a borrowed or mis-set machine, or working to a client's hours — and then
 * every screen must still agree with the emails and reminders they get, which
 * the server writes in the same profile zone.
 *
 * ── HOW EVERY SCREEN FOLLOWS IT ───────────────────────────────────────────
 *
 * The app formats dates with toLocaleString / toLocaleDateString /
 * toLocaleTimeString and Intl.DateTimeFormat (about 120 places). installTimeZone
 * makes all of them default to the chosen zone — when a call already names a
 * timeZone it is left alone. One switch, instead of 120 edits that the next
 * new screen would forget.
 *
 * What formatting cannot cover is code that READS the clock: getHours() and
 * getDate() (calendar grids, "today" grouping) and <input type="datetime-local">,
 * whose value is always the computer's wall clock. Those use the helpers below
 * — wallParts, dayKey, toZonedInput, fromZonedInput — which do the same sums
 * in the chosen zone.
 */

const STORE_KEY = 'kashi.timeZone'

export const browserZone = () => {
  // The native formatter: once installTimeZone runs, Intl.DateTimeFormat answers with the APP's zone.
  try { return new NativeDTF().resolvedOptions().timeZone || 'UTC' } catch { return 'UTC' }
}

let zone = null
const NativeDTF = Intl.DateTimeFormat
const native = {
  toLocaleString: Date.prototype.toLocaleString,
  toLocaleDateString: Date.prototype.toLocaleDateString,
  toLocaleTimeString: Date.prototype.toLocaleTimeString,
}

export const isValidZone = (z) => {
  if (!z) return false
  try { new NativeDTF('en-US', { timeZone: z }); return true } catch { return false }
}

/** The zone the app shows times in right now. */
export const appZone = () => zone || browserZone()

const withZone = (options) => (options && options.timeZone ? options : { ...(options || {}), timeZone: appZone() })

let installed = false
function patch() {
  if (installed) return
  installed = true
  // eslint-disable-next-line no-extend-native
  Date.prototype.toLocaleString = function (locales, options) { return native.toLocaleString.call(this, locales, withZone(options)) }
  // eslint-disable-next-line no-extend-native
  Date.prototype.toLocaleDateString = function (locales, options) { return native.toLocaleDateString.call(this, locales, withZone(options)) }
  // eslint-disable-next-line no-extend-native
  Date.prototype.toLocaleTimeString = function (locales, options) { return native.toLocaleTimeString.call(this, locales, withZone(options)) }
  function ZonedDateTimeFormat(locales, options) { return new NativeDTF(locales, withZone(options)) }
  ZonedDateTimeFormat.prototype = NativeDTF.prototype
  ZonedDateTimeFormat.supportedLocalesOf = NativeDTF.supportedLocalesOf.bind(NativeDTF)
  Intl.DateTimeFormat = ZonedDateTimeFormat
}

/**
 * Use this zone everywhere from now on. Remembered in the browser so the next
 * page load starts on the right clock before the server has answered.
 */
export function installTimeZone(z) {
  const next = isValidZone(z) ? z : browserZone()
  zone = next
  try { localStorage.setItem(STORE_KEY, next) } catch { /* private mode */ }
  patch()
  return next
}

/** At start-up: the zone this browser used last time, until the server confirms it. */
export function installRememberedTimeZone() {
  let z = null
  try { z = localStorage.getItem(STORE_KEY) } catch { /* private mode */ }
  return installTimeZone(z || browserZone())
}

export function forgetTimeZone() {
  try { localStorage.removeItem(STORE_KEY) } catch { /* ignore */ }
  zone = null
}

// ── Reading the clock in the app's zone ──────────────────────────────────

const partsFmt = new Map()
const fmtFor = (z) => {
  if (!partsFmt.has(z)) {
    partsFmt.set(z, new NativeDTF('en-US', {
      timeZone: z, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short',
    }))
  }
  return partsFmt.get(z)
}
const WEEKDAY = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }

/** A moment as the wall clock in the zone: { year, month (1-12), day, hour, minute, second, weekday (0=Sun) }. */
export function wallParts(d, z = appZone()) {
  const date = d instanceof Date ? d : new Date(d)
  const out = {}
  for (const p of fmtFor(z).formatToParts(date)) {
    if (p.type === 'weekday') out.weekday = WEEKDAY[p.value]
    else if (p.type !== 'literal') out[p.type] = Number(p.value)
  }
  if (out.hour === 24) out.hour = 0
  return out
}

const pad = (n) => String(n).padStart(2, '0')

/** "2026-12-19" — the date of a moment in the zone. For grouping by day and "is it today". */
export function dayKey(d, z = appZone()) {
  const p = wallParts(d, z)
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`
}

/** Minutes since midnight in the zone — where a meeting sits on a day grid. */
export function minutesOfDay(d, z = appZone()) {
  const p = wallParts(d, z)
  return p.hour * 60 + p.minute
}

/** The zone's offset from UTC at a moment, in minutes (IST = +330). */
function offsetMinutes(date, z) {
  const p = wallParts(date, z)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  return Math.round((asUtc - date.getTime()) / 60000)
}

/**
 * A wall-clock date and time IN THE ZONE → the exact moment. "10:00 on
 * 21 Dec in Asia/Kolkata" → 04:30 UTC, whatever the computer's own zone is.
 * Two passes so a time next to a daylight-saving change lands right.
 */
export function zonedMoment(year, month, day, hour = 0, minute = 0, z = appZone()) {
  const guess = Date.UTC(year, month - 1, day, hour, minute)
  let t = guess - offsetMinutes(new Date(guess), z) * 60000
  t = guess - offsetMinutes(new Date(t), z) * 60000
  return new Date(t)
}

/** A moment → "YYYY-MM-DDTHH:MM" for an <input type="datetime-local">, in the zone. */
export function toZonedInput(d, z = appZone()) {
  if (!d) return ''
  const date = d instanceof Date ? d : new Date(d)
  if (isNaN(date)) return ''
  const p = wallParts(date, z)
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`
}

/** "YYYY-MM-DDTHH:MM" typed in the zone → an ISO instant for the server. */
export function fromZonedInput(v, z = appZone()) {
  if (!v) return null
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)
  if (!m) return null
  return zonedMoment(+m[1], +m[2], +m[3], +m[4], +m[5], z).toISOString()
}

/** A date ("2026-12-21") and a time ("10:00") typed in the zone → ISO instant. */
export function fromZonedDateTime(date, time, z = appZone()) {
  if (!date || !time) return null
  return fromZonedInput(`${date}T${time}`, z)
}

/** The same wall-clock time n days later, on the zone's calendar (safe across daylight-saving changes). */
export function addDaysZoned(d, n, z = appZone()) {
  const p = wallParts(d, z)
  return zonedMoment(p.year, p.month, p.day + n, p.hour, p.minute, z)
}

/** Midnight at the start of the zone's day containing d. */
export function startOfDayZoned(d, z = appZone()) {
  const p = wallParts(d, z)
  return zonedMoment(p.year, p.month, p.day, 0, 0, z)
}

/** "2026-12-21" → midnight of that date in the zone. */
export function fromDayKey(key, z = appZone()) {
  const m = String(key || '').match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? zonedMoment(+m[1], +m[2], +m[3], 0, 0, z) : null
}

/** "Today" / "Tomorrow" / "Yesterday" — or null — for a moment, on the zone's calendar. */
export function relativeDay(d, z = appZone()) {
  const k = dayKey(d, z), now = new Date()
  if (k === dayKey(now, z)) return 'Today'
  if (k === dayKey(addDaysZoned(now, 1, z), z)) return 'Tomorrow'
  if (k === dayKey(addDaysZoned(now, -1, z), z)) return 'Yesterday'
  return null
}

// ── Plain dates ("2026-12-20") ───────────────────────────────────────────
//
// A due date, contract end or plan date is a DAY on the calendar, not a
// moment. new Date("2026-12-20") reads it as midnight UTC — which is still
// 19 Dec anywhere west of London, so it showed a day early there. These
// helpers keep a plain date as the date it says, and read a full timestamp's
// date on the person's clock.

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/
export const isDateOnly = (v) => typeof v === 'string' && DATE_ONLY.test(v)

/** "2026-12-20" for a plain date as it is, or for a timestamp on the zone's calendar. */
export function calendarKey(v, z = appZone()) {
  if (v == null || v === '') return null
  if (isDateOnly(v)) return v
  const d = v instanceof Date ? v : new Date(v)
  return isNaN(d) ? null : dayKey(d, z)
}

/** Whole days from today (negative = past), on the zone's calendar. */
export function daysFromToday(v, z = appZone()) {
  const k = calendarKey(v, z)
  if (!k) return null
  const [a1, a2, a3] = k.split('-').map(Number)
  const [b1, b2, b3] = dayKey(new Date(), z).split('-').map(Number)
  return Math.round((Date.UTC(a1, a2 - 1, a3) - Date.UTC(b1, b2 - 1, b3)) / 86400000)
}

/** A plain date or timestamp written as a date — a plain date never shifts by a day. */
export function formatCalendarDate(v, options, locales) {
  const k = calendarKey(v)
  if (!k) return ''
  return new Date(`${k}T00:00:00Z`).toLocaleDateString(locales, { ...(options || {}), timeZone: 'UTC' })
}

/** Short name of a zone right now — "IST", "GMT+4", "EST". */
export function zoneShortName(z = appZone(), at = new Date()) {
  try {
    return new NativeDTF('en-US', { timeZone: z, timeZoneName: 'short' }).formatToParts(at)
      .find(p => p.type === 'timeZoneName')?.value || z
  } catch { return z }
}

/** "Asia/Kolkata" → "Kolkata (IST, GMT+5:30)" — for pickers and labels. */
export function zoneLabel(z = appZone()) {
  const city = String(z).split('/').pop().replace(/_/g, ' ')
  let gmt = ''
  try {
    gmt = new NativeDTF('en-US', { timeZone: z, timeZoneName: 'shortOffset' }).formatToParts(new Date())
      .find(p => p.type === 'timeZoneName')?.value || ''
  } catch { /* older browsers */ }
  const short = zoneShortName(z)
  return `${city} (${[short, gmt].filter((x, i, a) => x && a.indexOf(x) === i).join(', ')})`
}

/** Every zone the browser knows (≈ 400), for a picker. */
export function allZones() {
  try {
    const list = Intl.supportedValuesOf?.('timeZone')
    if (Array.isArray(list) && list.length) return list.includes('UTC') ? list : ['UTC', ...list]
  } catch { /* fall through */ }
  return ['UTC', 'Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney', 'Europe/London',
    'Europe/Berlin', 'Europe/Paris', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles']
}
