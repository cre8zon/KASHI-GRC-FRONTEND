import api from '../config/axios.config'

/**
 * AI review of a vendor assessment's answers — suggestions for reviewers,
 * never decisions (see AssessmentAiReviewService on the backend).
 */
export const aiReviewApi = {
  get:   (assessmentId) => api.get(`/v1/assessments/${assessmentId}/ai-review`),
  start: (assessmentId) => api.post(`/v1/assessments/${assessmentId}/ai-review`),
}
