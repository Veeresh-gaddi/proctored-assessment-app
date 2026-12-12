import { NextResponse } from 'next/server';
import { authenticateReviewer } from '@/server/auth';
import { apiError, parseJsonBody } from '@/server/http';
import { getAssessmentService } from '@/server/serviceFactory';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  if (!authenticateReviewer(request.headers)) {
    return apiError(401, 'UNAUTHORIZED', 'Valid x-reviewer-key header is required');
  }

  const parsed = await parseJsonBody(request);
  if (!parsed.ok) {
    return apiError(400, 'INVALID_JSON', 'Request body must be valid JSON');
  }

  const { id } = await context.params;
  const service = getAssessmentService();
  const result = service.updateReviewerScore(id, parsed.data);
  if (!result.ok) {
    return apiError(result.status, result.code, result.message, result.extra, result.headers);
  }

  return NextResponse.json(result.data, { status: result.status });
}
