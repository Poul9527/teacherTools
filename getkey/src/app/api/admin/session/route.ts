import { NextResponse } from 'next/server';
import {
  ADMIN_COOKIE_NAME,
  checkAdminPassword,
  verifyAdminRequest,
} from '@/lib/auth';
import { signAdminSession } from '@/lib/crypto';
import { parseJsonBody } from '@/app/api/_utils/relay';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const auth = verifyAdminRequest(req);
  return NextResponse.json({
    authenticated: auth.ok,
    defaultPasswordHint: !process.env.ADMIN_PASSWORD,
  });
}

export async function POST(req: Request) {
  const parsed = await parseJsonBody(req);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: '请求格式错误' },
      { status: 400 }
    );
  }

  const password =
    typeof parsed.body.password === 'string' ? parsed.body.password : '';

  if (!checkAdminPassword(password)) {
    return NextResponse.json(
      { ok: false, error: '管理员密码错误' },
      { status: 401 }
    );
  }

  const token = signAdminSession({ role: 'admin' });
  const isHttps =
    req.headers.get('x-forwarded-proto') === 'https' ||
    new URL(req.url).protocol === 'https:';

  const res = NextResponse.json({
    ok: true,
    authenticated: true,
  });

  res.cookies.set(ADMIN_COOKIE_NAME, token, {
    httpOnly: true,
    path: '/',
    sameSite: 'lax',
    maxAge: 604800,
    secure: isHttps,
  });

  return res;
}

export async function DELETE() {
  const res = NextResponse.json({
    ok: true,
    authenticated: false,
  });

  res.cookies.set(ADMIN_COOKIE_NAME, '', {
    httpOnly: true,
    path: '/',
    sameSite: 'lax',
    maxAge: 0,
  });

  return res;
}
