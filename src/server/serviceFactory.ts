import { AssessmentService } from './assessmentService';
import { getEventRateLimiter } from './rateLimit';
import { getRepositories } from './repositories';

export function getAssessmentService(): AssessmentService {
  return new AssessmentService(getRepositories(), getEventRateLimiter());
}
