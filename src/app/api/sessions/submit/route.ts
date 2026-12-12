import { NextResponse } from 'next/server';
import { apiError, parseJsonBody } from '@/server/http';
import { getAssessmentService } from '@/server/serviceFactory';

export async function POST(request: Request): Promise<NextResponse> {
  const parsed = await parseJsonBody(request);
  if (!parsed.ok) {
    return apiError(400, 'INVALID_JSON', 'Request body must be valid JSON');
  }

  const service = getAssessmentService();
  const result = service.submitSession(request.headers, parsed.data);
  if (!result.ok) {
    return apiError(result.status, result.code, result.message, result.extra, result.headers);
  }

  return NextResponse.json(result.data, { status: result.status });
}
