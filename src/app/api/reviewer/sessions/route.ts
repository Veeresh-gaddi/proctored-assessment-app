import { NextResponse } from 'next/server';
import { authenticateReviewer } from '@/server/auth';
import { apiError } from '@/server/http';
import { getAssessmentService } from '@/server/serviceFactory';

export async function GET(request: Request): Promise<NextResponse> {
  if (!authenticateReviewer(request.headers)) {
    return apiError(401, 'UNAUTHORIZED', 'Valid x-reviewer-key header is required');
  }

  const service = getAssessmentService();
  const sessions = service.listReviewerSessions();
  return NextResponse.json({ sessions }, { status: 200 });
}
