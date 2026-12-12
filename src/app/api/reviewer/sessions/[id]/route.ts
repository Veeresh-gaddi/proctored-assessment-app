import { NextResponse } from 'next/server';
import { authenticateReviewer } from '@/server/auth';
import { apiError } from '@/server/http';
import { getAssessmentService } from '@/server/serviceFactory';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  if (!authenticateReviewer(request.headers)) {
    return apiError(401, 'UNAUTHORIZED', 'Valid x-reviewer-key header is required');
  }

  const { id } = await context.params;
  const service = getAssessmentService();
  const result = service.getReviewerSessionDetail(id);
  if (!result.ok) {
    return apiError(result.status, result.code, result.message, result.extra, result.headers);
  }

  return NextResponse.json(result.data, { status: result.status });
}
