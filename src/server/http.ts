import { NextResponse } from 'next/server';

export function apiError(
  status: number,
  code: string,
  message: string,
  extra?: Record<string, unknown>,
  headers?: HeadersInit,
): NextResponse {
  return NextResponse.json(
    {
      error: { code, message },
      ...(extra ?? {}),
    },
    { status, headers },
  );
}

export async function parseJsonBody(
  request: Request,
): Promise<{ ok: true; data: unknown } | { ok: false }> {
  try {
    const text = await request.text();
    if (!text.trim()) {
      return { ok: true, data: {} };
    }
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}
