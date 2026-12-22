/**
 * Converts a Crew name into a URL-safe A2A slug (lowercase letters, digits, hyphens).
 */
export function slugifyCrewName(name: string): string {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/g, "");
  return slug || "crew";
}

/**
 * Normalizes user-typed slug input while keeping it valid for URL paths.
 */
export function sanitizeCrewSlugInput(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+/, "")
    .slice(0, 64);
}

/**
 * Strictly validates an A2A crew slug to prevent path traversal or injection.
 */
export function isValidCrewSlug(slug: string): boolean {
  return /^[a-z0-9][a-z0-9-]{0,63}$/.test(slug);
}

/**
 * Resolves the effective A2A slug for a workflow.
 */
export function getWorkflowSlug(workflow: {
  id: string;
  name: string;
  slug?: string;
}): string {
  const explicit = workflow.slug?.trim().toLowerCase().replace(/-+$/g, "");
  if (explicit && isValidCrewSlug(explicit)) return explicit;
  const fromName = slugifyCrewName(workflow.name);
  if (isValidCrewSlug(fromName)) return fromName;
  return slugifyCrewName(workflow.id);
}
