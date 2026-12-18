import { createElement, useEffect, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSelector } from 'react-redux'
import toast from 'react-hot-toast'
import { selectAuth } from '../store/slices/authSlice'
import { timeZoneApi } from '../api/timeZone.api'
import { appZone, browserZone, installTimeZone, isValidZone, zoneLabel } from '../lib/timeZone'

export const TIME_ZONE_QUERY = ['me-time-zone']

/**
 * Keeps the app on the signed-in person's clock. Mounted once, in AppShell.
 *
 *   1. Asks the server for my zone (GET /v1/me/time-zone).
 *   2. Never chosen (a new account, or everyone before this existed): saves
 *      this browser's zone as theirs, silently. Nobody has to find a setting
 *      for times to be right — and their emails and reminders now use it too.
 *   3. If the zone differs from the one the page started with (changed on
 *      another device, or a different person on this browser), installs it
 *      and reloads once, so every screen redraws on the right clock.
 *   4. Travelling: the profile says India, the laptop says Dubai — once per
 *      session it says so, with a one-click switch. Times stay on the profile
 *      clock until they choose, so screens and emails never disagree.
 */
export function useTimeZoneSync() {
  const { userId, token } = useSelector(selectAuth)
  const qc = useQueryClient()
  const handled = useRef(null)
  const { data } = useQuery({
    queryKey: [...TIME_ZONE_QUERY, userId],
    queryFn: () => timeZoneApi.get(),
    enabled: !!userId && !!token,
    staleTime: 10 * 60_000,
  })

  useEffect(() => {
    // The API client returns the body's data already; older shapes kept just in case.
    const d = data?.timeZone ? data : data?.data?.timeZone ? data.data : null
    if (!d || !userId || handled.current === `${userId}:${d.timeZone}:${d.userTimeZone}`) return
    handled.current = `${userId}:${d.timeZone}:${d.userTimeZone}`
    const here = browserZone()

    if (!d.userTimeZone) {
      // First time: this browser's zone becomes theirs.
      timeZoneApi.setMine(here)
        .then(() => qc.invalidateQueries({ queryKey: TIME_ZONE_QUERY }))
        .catch(() => { /* keep showing the browser's zone; try again next sign-in */ })
      if (appZone() !== here) { installTimeZone(here); window.location.reload() }
      return
    }

    if (d.timeZone !== appZone()) {
      // Reload at most once a minute: a zone this browser does not know would
      // otherwise install as the browser's own, differ again, and loop.
      let recent = false
      try { recent = Date.now() - Number(sessionStorage.getItem('kashi.tz.reloadAt') || 0) < 60_000 } catch { /* ignore */ }
      if (isValidZone(d.timeZone) && !recent) {
        try { sessionStorage.setItem('kashi.tz.reloadAt', String(Date.now())) } catch { /* ignore */ }
        installTimeZone(d.timeZone)
        window.location.reload()
      }
      return
    }

    // On the move: offer this computer's zone, once per session.
    const asked = `kashi.tz.asked.${userId}.${here}`
    let seen = false
    try { seen = sessionStorage.getItem(asked) === '1'; sessionStorage.setItem(asked, '1') } catch { /* ignore */ }
    if (here !== d.timeZone && !seen) {
      toast.custom((t) => createElement('div', {
        className: 'glass-overlay rounded-card shadow-overlay px-4 py-3 max-w-sm text-sm text-text-primary',
      },
        createElement('p', { className: 'font-medium' }, 'Your computer is in another time zone'),
        createElement('p', { className: 'text-xs text-text-secondary mt-1' },
          `Times are shown in ${zoneLabel(d.timeZone)}, your profile's zone. This computer is on ${zoneLabel(here)}.`),
        createElement('div', { className: 'mt-2 flex gap-2 justify-end' },
          createElement('button', {
            type: 'button', className: 'px-2 h-7 rounded-ctl text-xs text-text-secondary hover:bg-surface-overlay',
            onClick: () => toast.dismiss(t.id),
          }, 'Keep'),
          createElement('button', {
            type: 'button', className: 'px-2.5 h-7 rounded-ctl text-xs font-medium bg-brand-500 text-brand-on hover:opacity-90',
            onClick: async () => {
              toast.dismiss(t.id)
              try { await timeZoneApi.setMine(here); installTimeZone(here); window.location.reload() }
              catch { toast.error('Could not change your time zone') }
            },
          }, `Use ${here.split('/').pop().replace(/_/g, ' ')} time`),
        ),
      ), { duration: 15000, id: 'tz-mismatch' })
    }
  }, [data, userId, qc])
}
