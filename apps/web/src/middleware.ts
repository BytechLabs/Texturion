import { isLocale } from "@loonext/shared";
import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import {
  decideAuthRedirect,
  hasSupabaseSessionCookie,
  isAuthPage,
  isTransientAuthBlip,
} from "@/lib/auth/redirects";
import { SWITCH_ACCOUNT_PATH } from "@/lib/auth/email-link";
import { AUTH_LOCALE_COOKIE, AUTH_LOCALE_HEADER, authLocale } from "@/i18n/auth-locale";
import { decideBlogRoute, decideHostRedirect, decideTryRoute } from "@/lib/hosts";
import { SUPABASE_COOKIE_OPTIONS } from "@/lib/supabase/cookie-options";

/**
 * Session-refreshing auth middleware (SPEC §10, G12): enforces the
 * marketing/app host split first (D27 — app paths live on the app origin,
 * marketing paths on the site origin; active only when NEXT_PUBLIC_APP_ORIGIN
 * is set), then protects the (app) and /onboarding routes, bounces signed-in
 * users off the auth pages, and keeps the Supabase cookie session fresh on
 * every matched request.
 *
 * Edge runtime on purpose (SPEC §3). Next 16 deprecates this file name in
 * favour of proxy.ts, but proxy runs only on Node, and the OpenNext adapter's
 * Node middleware support is experimental and not officially maintained. The
 * deprecation warning on every build is the price of staying on the runtime
 * production has always run.
 */
export async function middleware(request: NextRequest) {
  // Blog subdomain FIRST (#130): blog.loonext.com serves blog content at its
  // root via an internal rewrite (the URL stays on the subdomain) and bounces
  // every non-blog path — the marketing chrome's root-relative links — to the
  // canonical site. Only active when NEXT_PUBLIC_BLOG_ORIGIN is set.
  const blogRoute = decideBlogRoute({
    host: request.headers.get("host"),
    pathname: request.nextUrl.pathname,
    search: request.nextUrl.search,
    blogOrigin: process.env.NEXT_PUBLIC_BLOG_ORIGIN || undefined,
  });
  if (blogRoute?.kind === "rewrite") {
    const url = request.nextUrl.clone();
    url.pathname = blogRoute.pathname;
    return NextResponse.rewrite(url);
  }
  if (blogRoute?.kind === "redirect") {
    return NextResponse.redirect(blogRoute.url, 308);
  }

  // The sample business (D340) has no sign-in to look at. 307: this host may serve more later.
  const tryRoute = decideTryRoute({
    host: request.headers.get("host"),
    pathname: request.nextUrl.pathname,
    search: request.nextUrl.search,
    tryOrigin: process.env.NEXT_PUBLIC_TRY_ORIGIN || undefined,
    appOrigin: process.env.NEXT_PUBLIC_APP_ORIGIN || undefined,
  });
  if (tryRoute?.kind === "redirect") return NextResponse.redirect(tryRoute.url, 307);
  if (tryRoute) return NextResponse.next({ headers: { "X-Robots-Tag": "noindex" } });

  // Host split BEFORE any auth work: a cross-host hop needs no session read.
  // 308: the mapping is architectural and stable (and safe — these are GET
  // navigations; the app itself never POSTs cross-surface).
  const hostRedirect = decideHostRedirect({
    host: request.headers.get("host"),
    pathname: request.nextUrl.pathname,
    search: request.nextUrl.search,
    appOrigin: process.env.NEXT_PUBLIC_APP_ORIGIN || undefined,
  });
  if (hostRedirect) {
    return NextResponse.redirect(hostRedirect, 308);
  }

  const { pathname, searchParams, protocol } = request.nextUrl;
  const localizedAuth =
    isAuthPage(pathname) ||
    pathname === "/update-password" ||
    pathname === SWITCH_ACCOUNT_PATH ||
    pathname.startsWith("/invite/") ||
    pathname.startsWith("/recovery/") ||
    pathname === "/onboarding" ||
    pathname.startsWith("/onboarding/");
  const localeHint = localizedAuth ? searchParams.get("lang") : null;
  const explicitLocale = isLocale(localeHint) ? localeHint : null;
  if (localizedAuth) {
    const stored = request.cookies.get(AUTH_LOCALE_COOKIE)?.value;
    request.headers.set(
      AUTH_LOCALE_HEADER,
      authLocale(explicitLocale ?? stored, request.headers.get("accept-language")),
    );
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      // The THIRD writer of this cookie, and the one that writes it most often:
      // `getClaims()` below is normally the first thing to notice an expired
      // access token, so this rewrites the session about once an hour. `Secure` is not
      // part of a cookie's identity, so omitting it here REPLACED the secure
      // cookie the browser and server clients set — which made securing those two
      // alone no fix at all, just a flag that was absent for most of the cookie's
      // life. The value is the serialized session, refresh token included.
      cookieOptions: SUPABASE_COOKIE_OPTIONS,
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
        },
      },
    },
  );

  // getClaims() checks the access token's signature locally against the
  // project's signing keys, cached per isolate, and refreshes the session
  // cookie via setAll above when the token has expired. getUser() asked
  // Supabase over the network on every document, navigation and prefetch, to
  // decide only what the cookie already decides. Never trust getSession()
  // alone here. It can fail TRANSIENTLY (a refresh or key fetch hiccup, a cold
  // isolate), returning an error or throwing, which must NOT be read as
  // "signed out".
  let signedIn = false;
  let authErrored: boolean;
  try {
    const result = await supabase.auth.getClaims();
    signedIn = result.data?.claims != null;
    authErrored = result.error !== null;
  } catch {
    authErrored = true;
  }

  const redirect = decideAuthRedirect(request.nextUrl.pathname, signedIn, request.nextUrl.search);
  if (redirect) {
    // Suppress an intermittent protected-path → /login bounce when the check
    // only blipped while a session cookie is present: honoring it hard-reloads
    // the client-side navigation (the "Loading your workspace…" full refresh)
    // and then bounces back. Real auth is enforced downstream, so this fails
    // OPEN safely; a genuinely missing session still redirects.
    const cookieNames = request.cookies.getAll().map((c) => c.name);
    const blip = isTransientAuthBlip(
      redirect,
      authErrored,
      hasSupabaseSessionCookie(cookieNames),
    );
    if (!blip) {
      const url = request.nextUrl.clone();
      url.pathname = redirect.pathname;
      url.search = redirect.search;
      if (explicitLocale) url.searchParams.set("lang", explicitLocale);
      return NextResponse.redirect(url);
    }
  }

  if (explicitLocale) {
    response.cookies.set(AUTH_LOCALE_COOKIE, explicitLocale, {
      httpOnly: true,
      maxAge: 60 * 60 * 24,
      path: "/",
      sameSite: "lax",
      secure: protocol === "https:",
    });
  }
  return response;
}

export const config = {
  // Skip static assets and files; run everywhere a session decision matters.
  // /rss.xml is the one dotted path that NEEDS middleware: the blog host
  // rewrites it to /blog/rss.xml (#130) — the dotted-file exclusion above
  // would otherwise skip it and 404 the feed on blog.loonext.com.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*[.].*).*)", "/rss.xml"],
};
