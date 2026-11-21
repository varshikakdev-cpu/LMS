/**
 * Branding Sanitizer & Security Validator.
 *
 * Enforces strict CSS injection defense, XSS prevention, and asset URL safety
 * for multi-tenant institutional branding (Milestone 5 Slice 5.1).
 */

const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/
const HTML_TAG_REGEX = /<[^>]*>?/gm

export const ALLOWED_FONT_FAMILIES: readonly string[] = [
  'Inter',
  'Roboto',
  'Open Sans',
  'Lato',
  'Montserrat',
  'Poppins',
  'Geist',
  'Plus Jakarta Sans',
]

/**
 * Validates whether a hex string is a valid 6-character hex color (#RRGGBB).
 */
export function isValidHexColor(value: unknown): boolean {
  if (typeof value !== 'string') return false
  return HEX_COLOR_REGEX.test(value.trim())
}

/**
 * Checks if a URL is safe for browser presentation (https/http only; forbids javascript:, data:, etc.).
 */
export function isSafeAssetUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (!trimmed) return false

  // Forbid dangerous protocols
  const lower = trimmed.toLowerCase()
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('file:')
  ) {
    return false
  }

  try {
    const url = new URL(trimmed)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

/**
 * Validates and normalizes font family against approved whitelist.
 */
export function sanitizeFontFamily(font: unknown): string {
  if (typeof font !== 'string') return 'Inter'
  const trimmed = font.trim()
  const match = ALLOWED_FONT_FAMILIES.find((f) => f.toLowerCase() === trimmed.toLowerCase())
  return match ?? 'Inter'
}

/**
 * Strips HTML tags, trims, and truncates text to avoid injection or storage bloat.
 */
export function sanitizeText(raw: unknown, maxLength = 500): string {
  if (typeof raw !== 'string') return ''
  const stripped = raw.replace(HTML_TAG_REGEX, '').trim()
  return stripped.slice(0, maxLength)
}
