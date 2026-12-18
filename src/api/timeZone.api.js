import api from '../config/axios.config'

/**
 * My time zone and my organisation's default — /v1/me scope.
 *   get()                  { timeZone, userTimeZone, organisationTimeZone, canEditOrganisation }
 *   setMine(zone)          an IANA name, e.g. "Asia/Kolkata"
 *   setOrganisation(zone)  needs ROLE_MANAGE (organisation admins)
 */
export const timeZoneApi = {
  get:             ()     => api.get('/v1/me/time-zone'),
  setMine:         (zone) => api.put('/v1/me/time-zone', { timeZone: zone }),
  setOrganisation: (zone) => api.put('/v1/me/organisation-time-zone', { timeZone: zone }),
}
