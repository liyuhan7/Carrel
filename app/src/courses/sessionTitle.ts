export const SESSION_TITLE_MAX_LENGTH = 80

export function normalizeSessionTitle (raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, SESSION_TITLE_MAX_LENGTH)
}
