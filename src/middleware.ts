import { NextResponse, type NextRequest } from "next/server";

/**
 * Cheap first gate: no session cookie, no app. The real check (token valid,
 * not expired, user active, 2FA passed) happens server-side in requireUser().
 */
const PUBLIC = [
  /^\/login(\/|$)/,
  /^\/api\/public\//,
  /^\/api\/demo\//,
  /^\/dr\//,
  /^\/denied$/,
  /^\/_next\//,
  /^\/favicon/,
  /^\/icon/,
  // Static files from /public (the login photo must load before sign-in).
  /^\/images\//,
  /^\/robots\.txt$/,
];

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((re) => re.test(pathname))) return NextResponse.next();
  const has = req.cookies.has("dz_session") || req.cookies.has("__Host-dz_session");
  if (!has) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname)}`;
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
