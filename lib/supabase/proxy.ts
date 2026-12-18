import { createServerClient } from "@supabase/ssr"
import { NextResponse, type NextRequest } from "next/server"

import type { Database } from "./database.types"
import { getSupabaseEnv } from "./env"

const PROTECTED_PREFIXES = ["/app", "/admin"]

// Kept in step with ADMIN_LOGIN_PATH in lib/auth.ts (that module is server-only).
const ADMIN_LOGIN_PATH = "/admin/login"
// The page that renders the sign-in form. Its old public URL is retired: it is reached only
// through ADMIN_LOGIN_PATH, which is rewritten to it below.
const LOGIN_PAGE = "/login"

function under(pathname: string, prefix: string) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`)
}

function isProtected(pathname: string) {
  return pathname !== ADMIN_LOGIN_PATH && PROTECTED_PREFIXES.some((p) => under(pathname, p))
}

// Refreshes the Supabase auth session cookie on each request so Server
// Components always see a valid session. Called from the root proxy.ts.
//
// It also routes sign-in: /admin/login is rewritten to the login page (everything in
// app/admin renders inside the protected admin layout), and the old /login URL redirects there.
//
// This is only an optimistic check: signed-out visitors are sent to /admin/login
// before /admin renders (and home before /app). Role checks (user vs admin) are NOT done
// here — they happen on the server in lib/auth.ts (requireProfile /
// requireAdmin) and are enforced again by RLS in the database.
export async function updateSession(request: NextRequest) {
  const { url, publishableKey } = getSupabaseEnv()
  let response = NextResponse.next({ request })

  const supabase = createServerClient<Database>(url, publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll()
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        )
        response = NextResponse.next({ request })
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        )
        Object.entries(headers).forEach(([key, value]) =>
          response.headers.set(key, value)
        )
      },
    },
  })

  // Do not run code between createServerClient and getClaims() — it
  // validates the JWT and triggers a token refresh when needed.
  const { data } = await supabase.auth.getClaims()
  const { pathname } = request.nextUrl

  // Keep any cookie changes (e.g. a cleared expired session) on whatever is returned.
  const withCookies = (next: NextResponse) => {
    response.cookies.getAll().forEach((cookie) => next.cookies.set(cookie))
    return next
  }

  if (pathname === LOGIN_PAGE) {
    const url = request.nextUrl.clone()
    url.pathname = ADMIN_LOGIN_PATH
    return withCookies(NextResponse.redirect(url))
  }

  if (pathname === ADMIN_LOGIN_PATH) {
    const url = request.nextUrl.clone()
    url.pathname = LOGIN_PAGE
    return withCookies(NextResponse.rewrite(url, { request }))
  }

  if (!data?.claims && isProtected(pathname)) {
    const url = request.nextUrl.clone()
    url.pathname = under(pathname, "/admin") ? ADMIN_LOGIN_PATH : "/"
    url.search = ""
    return withCookies(NextResponse.redirect(url))
  }

  return response
}
