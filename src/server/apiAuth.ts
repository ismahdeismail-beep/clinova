export const API_AUTH_EXEMPT_PREFIXES = [
  '/api/health',
  '/api/ready',
  '/api/whatsapp',
  '/api/push',
  '/api/notifications',
  '/api/images',
  '/api/drugs',
  '/api/gemini',
  '/api/ai',
  '/api/library',
  '/api/admin/images',
] as const

export function isApiAuthExempt(url: string): boolean {
  const path = String(url || '')
    .split('?')[0]
    .replace(/\/+$/, '')
  if (!path) return false
  return API_AUTH_EXEMPT_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))
}
