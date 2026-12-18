/**
 * Resolves an API path relative to Vite's configured base URL (`import.meta.env.BASE_URL`).
 * Works both at root ("/") and under sub-paths (e.g. "/relay-studio/").
 */
export function apiUrl(path: string): string {
  const cleanPath = path.replace(/^\/+/, "");
  const base = import.meta.env.BASE_URL || "/";
  const normalizedBase = base.endsWith("/") ? base : `${base}/`;
  return `${normalizedBase}${cleanPath}`;
}
