/**
 * Optional live signal from WordPress.org. Opt-in only (audit --live-signal).
 * The version-check API answers which WordPress release a PHP version can
 * run; it is a lagging platform signal, never ground truth, and it never
 * changes a verdict. As verified 2026-11-30 the response carries no
 * is_secure field, and the old servehappy endpoint returns 404.
 */

export interface WpSignal {
  php: string;
  status: number | null;
  offers: number | null;
  hasIsSecureField: boolean;
  note: string;
}

const VERSION_CHECK =
  "https://api.wordpress.org/core/version-check/1.7/?version=6.9&locale=en_US&php_version=";

export async function fetchWpSignal(
  php: string,
  timeoutMs = 8000,
): Promise<WpSignal> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${VERSION_CHECK}${encodeURIComponent(php)}`, {
      signal: ctrl.signal,
      headers: { "user-agent": "phpfleet/0.1.0 (live-signal probe)" },
    });
    if (!res.ok) {
      return {
        php,
        status: res.status,
        offers: null,
        hasIsSecureField: false,
        note: `WordPress.org version-check API returned HTTP ${res.status} - signal unavailable.`,
      };
    }
    const body = (await res.json()) as Record<string, unknown>;
    const offers = Array.isArray(body["offers"]) ? body["offers"].length : 0;
    const hasField = "is_secure" in body;
    return {
      php,
      status: res.status,
      offers,
      hasIsSecureField: hasField,
      note: hasField
        ? `WordPress.org reports is_secure=${String(body["is_secure"])} for PHP ${php} - a lagging platform signal, not a verdict.`
        : `WordPress.org version-check API (HTTP 200, ${offers} offer(s)) carries no is_secure field for PHP ${php} - the platform signal cannot be read this way.`,
    };
  } catch (e) {
    return {
      php,
      status: null,
      offers: null,
      hasIsSecureField: false,
      note: `WordPress.org probe failed for PHP ${php}: ${(e as Error).message} - signal unavailable (offline is fine; the audit does not need it).`,
    };
  } finally {
    clearTimeout(timer);
  }
}
