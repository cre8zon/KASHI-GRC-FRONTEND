import api from '../config/axios.config'

export const vendorsApi = {
  list:      (params)   => api.get('/v1/vendors', { params }),
  getById:   (id)       => api.get(`/v1/vendors/${id}`),
  update:    (id, data) => api.put(`/v1/vendors/${id}`, data),
  riskScore: (id)       => api.post(`/v1/vendors/${id}/calculate-risk`),

  /**
   * Onboard a new vendor.
   * Payload includes primaryContact (becomes VENDOR_VRM, gets welcome email).
   * Backend: creates Vendor, calculates risk, starts workflow instance, sends invite.
   */
  onboard: (data) => api.post('/v1/vendors/onboard', data),
  activate: (id) => api.patch(`/v1/vendors/${id}/activate`),
  restartWorkflow: (vendorId, workflowId) =>
  // Workflow start involves DB writes, role resolution, auto-step execution,
  // and assessment snapshotting — can take 10-30s on a remote DB (Aiven).
  // Use a 90s timeout so a successful-but-slow call isn't mistaken for a failure.
  api.post(`/v1/vendors/${vendorId}/restart-workflow`, null, {
    params: { workflowId },
    timeout: 90000,
  }),
  assessments: (vendorId) => api.get(`/v1/vendors/${vendorId}/assessments`),

  contracts: {
    list:   (vendorId)       => api.get(`/v1/vendors/${vendorId}/contracts`),
    create: (vendorId, data) => api.post(`/v1/vendors/${vendorId}/contracts`, data),
    update: (vendorId, contractId, data) => api.put(`/v1/vendors/${vendorId}/contracts/${contractId}`, data),
  },

  documents: {
    list: (vendorId)       => api.get(`/v1/vendors/${vendorId}/documents`),
    link: (vendorId, data) => api.post(`/v1/vendors/${vendorId}/documents`, data),
  },

  tiers: {
    list:   (params)      => api.get('/v1/vendor-tiers', { params }),
    create: (data)        => api.post('/v1/vendor-tiers', data),
    update: (id, data)    => api.put(`/v1/vendor-tiers/${id}`, data),
  },

  // Eligible users for next workflow step (org resolves vendor-side users)
  nextStepEligibleUsers: (instanceId) =>
    api.get(`/v1/workflows/instances/${instanceId}/next-step-eligible-users`),

  // ── Bulk import: register vendors from a spreadsheet (no assessment, no email) ──
  importTemplate: () => api.get('/v1/vendors/import/template', { responseType: 'blob' }),
  importPreview: (file) => {
    const form = new FormData()
    form.append('file', file)
    return api.post('/v1/vendors/import/preview', form, {
      headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000,
    })
  },
  importVendors: (file) => {
    const form = new FormData()
    form.append('file', file)
    // One transaction per row, and contact users are created on the way — a
    // few hundred rows on a remote database takes a while.
    return api.post('/v1/vendors/import', form, {
      headers: { 'Content-Type': 'multipart/form-data' }, timeout: 300000,
    })
  },

  // Start the assessment for registered vendors — runs in the background,
  // returns { accepted, skipped } at once.
  startAssessments: (vendorIds) => api.post('/v1/vendors/start-assessments', { vendorIds }),

  // Due / overdue for re-assessment, plus vendors never assessed
  // The organisation's inherent-risk rubric and each vendor's risk profile under it
  riskRubric: {
    get:         () => api.get('/v1/vendors/risk-rubric'),
    save:        (rubric) => api.put('/v1/vendors/risk-rubric', { rubric }),
    reset:       () => api.delete('/v1/vendors/risk-rubric'),
    recalculate: () => api.post('/v1/vendors/risk-rubric/recalculate'),
  },
  riskProfile: (vendorId) => api.get(`/v1/vendors/${vendorId}/risk-profile`),
  saveRiskFactors: (vendorId, factors) => api.put(`/v1/vendors/${vendorId}/risk-factors`, { factors }),

  // Re-assessment: last completed assessment's answers matched to this one
  previousAnswers: (assessmentId) => api.get(`/v1/assessments/${assessmentId}/previous-answers`),

  // Discovery: third-party apps in use (Google Workspace / Microsoft connectors, or an uploaded list)
  discovery: {
    list:      (status) => api.get('/v1/vendors/discovery', { params: { status: status || undefined } }),
    scan:      () => api.post('/v1/vendors/discovery/scan'),
    upload:    (file) => {
      const form = new FormData()
      form.append('file', file)
      return api.post('/v1/vendors/discovery/upload', form, { headers: { 'Content-Type': 'multipart/form-data' } })
    },
    addVendor: (id) => api.post(`/v1/vendors/discovery/${id}/add-vendor`),
    decide:    (id, status, vendorId) => api.patch(`/v1/vendors/discovery/${id}`, { status, vendorId }),
  },

  // Monitoring: breaches, exploited vulnerabilities, certificates — from free public sources
  monitoring: {
    forVendor: (vendorId) => api.get(`/v1/vendors/${vendorId}/signals`),
    open:      () => api.get('/v1/vendors/signals'),
    decide:    (id, status, note) => api.patch(`/v1/vendors/signals/${id}`, { status, note }),
    run:       () => api.post('/v1/vendors/monitoring/run'),
    // The organisation's own ratings subscription (SecurityScorecard / UpGuard).
    // The key is write-only: reads return only its last four characters.
    ratingsSettings:     () => api.get('/v1/vendors/ratings-settings'),
    saveRatingsSettings: (body) => api.put('/v1/vendors/ratings-settings', body),
    removeRatingsSettings: () => api.delete('/v1/vendors/ratings-settings'),
    testRatings:         (domain) => api.post('/v1/vendors/ratings-settings/test', { domain: domain || undefined }),
  },

  // The programme at a glance — review progress by risk, overdue, DPA, owners, certificates
  overview: () => api.get('/v1/vendors/overview'),
  // Who suspended or offboarded a vendor, when and why (newest first).
  statusHistory: (vendorId) => api.get(`/v1/vendors/${vendorId}/status-history`),

  reassessments: (withinDays = 30) => api.get('/v1/vendors/reassessments', { params: { withinDays } }),

  // SOC 2 / ISO 27001 certificates and what the vendor's tier requires
  certificates: {
    list:   (vendorId)         => api.get(`/v1/vendors/${vendorId}/certificates`),
    add:    (vendorId, data)   => api.post(`/v1/vendors/${vendorId}/certificates`, data),
    remove: (vendorId, certId) => api.delete(`/v1/vendors/${vendorId}/certificates/${certId}`),
    status: (vendorId)         => api.get(`/v1/vendors/${vendorId}/certificate-status`),
  },
}