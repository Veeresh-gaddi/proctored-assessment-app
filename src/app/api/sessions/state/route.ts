import { NextResponse } from 'next/server';
import { apiError } from '@/server/http';
import { getAssessmentService } from '@/server/serviceFactory';

export async function GET(request: Request): Promise<NextResponse> {
  const url = new URL(request.url);
  const targetSessionId = url.searchParams.get('sessionId')?.trim() || undefined;

  const service = getAssessmentService();
  const result = service.getSessionState(request.headers, targetSessionId);
  if (!result.ok) {
    return apiError(result.status, result.code, result.message, result.extra, result.headers);
  }

  return NextResponse.json(result.data, { status: result.status });
}
