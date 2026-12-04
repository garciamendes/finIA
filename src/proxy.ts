import createIntlMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { routing } from "@/i18n/routing";
import { hasPublicEnv } from "@/lib/env";
import { refreshSession } from "@/lib/supabase/proxy";

const handleI18n = createIntlMiddleware(routing);

/** Routes reachable without a session (path after the locale prefix). */
const PUBLIC_PATHS = ["/login", "/install", "/offline", "/dev"];

function splitLocale(pathname: string): { locale: string | null; rest: string } {
  const [, maybeLocale, ...rest] = pathname.split("/");
  if (maybeLocale && (routing.locales as readonly string[]).includes(maybeLocale)) {
    return { locale: maybeLocale, rest: `/${rest.join("/")}`.replace(/\/$/, "") || "/" };
  }
  return { locale: null, rest: pathname };
}

function isPublic(rest: string) {
  return PUBLIC_PATHS.some((p) => rest === p || rest.startsWith(`${p}/`));
}

const NOT_CONFIGURED_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Not configured</title></head><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;line-height:1.5"><h1>This deployment is not configured</h1><p>The Supabase environment variables are missing for this environment (for example a Vercel preview). Add them in the Vercel project settings and redeploy.</p><p lang="pt-BR">Este deploy não tem as variáveis do Supabase. Adicione-as nas configurações do projeto na Vercel e faça um novo deploy.</p></body></html>`;

export async function proxy(request: NextRequest) {
  if (!hasPublicEnv()) {
    return new NextResponse(NOT_CONFIGURED_HTML, {
      status: 503,
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
    });
  }

  const response = handleI18n(request);

  // next-intl redirected (e.g. "/" -> "/pt-BR"): let the browser follow it first.
  if (response.headers.get("location")) return response;

  const { locale, rest } = splitLocale(request.nextUrl.pathname);
  const { userId } = await refreshSession(request, response);

  if (!locale) return response;

  if (!userId && !isPublic(rest)) {
    const url = request.nextUrl.clone();
    url.pathname = `/${locale}/login`;
    url.search = rest !== "/" ? `?next=${encodeURIComponent(rest)}` : "";
    return withCookies(NextResponse.redirect(url), response);
  }

  if (userId && rest === "/login") {
    const url = request.nextUrl.clone();
    url.pathname = `/${locale}`;
    url.search = "";
    return withCookies(NextResponse.redirect(url), response);
  }

  return response;
}

/** Carries refreshed auth/locale cookies over to a redirect response. */
function withCookies(target: NextResponse, source: NextResponse) {
  for (const cookie of source.cookies.getAll()) target.cookies.set(cookie);
  return target;
}

export const config = {
  // Skip API routes, Next internals, the service worker and static files.
  matcher: ["/((?!api|_next|_vercel|serwist|monitoring|.*\\..*).*)"],
};
