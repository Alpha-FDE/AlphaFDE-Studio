/**
 * AlphaFDE Studio — JSON column helpers
 *
 * Rows carry the full source record in `raw_json` alongside the normalized
 * columns. Channel-specific fields (agency, amount_label, event dates, media
 * thumbnails) have no dedicated column, so responses merge the source record
 * back in while the normalized columns stay authoritative.
 */

/** Parse a JSON column that may be NULL, empty or corrupt. Never throws. */
export function parseJsonRecord(value: unknown): Record<string, any> {
  if (typeof value !== "string" || value.trim() === "") return {};
  try {
    const parsed = JSON.parse(value);
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, any>)
      : {};
  } catch {
    return {};
  }
}

/** Merge the stored source record under the normalized fields (normalized wins). */
export function withRawRecord<T extends object>(raw: unknown, normalized: T): T {
  return { ...parseJsonRecord(raw), ...normalized };
}
