type HeaderSource = { headers: { get(name: string): string | null }; url?: string };

/** Server-only. Resolve the public origin used inside QR links (APP_URL wins, else proxy headers). */
export function resolvePublicOrigin(source: HeaderSource, env: Record<string, string | undefined> = process.env): string {
  const configured = env.APP_URL?.trim() || env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      /* fall through to request headers */
    }
  }
  const host = source.headers.get("x-forwarded-host") ?? source.headers.get("host");
  const proto = source.headers.get("x-forwarded-proto") ?? (host?.startsWith("localhost") || host?.startsWith("127.") ? "http" : "https");
  if (host) return `${proto.split(",")[0].trim()}://${host.split(",")[0].trim()}`;
  return source.url ? new URL(source.url).origin : "";
}
