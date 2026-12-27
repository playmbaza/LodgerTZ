// Only accept this app's lodge links; never redirect to arbitrary scanned URLs.
const productionOrigins = new Set([
  'https://lodgeledger-tz.vercel.app',
  'https://lodgeledger-tz-dmbazzas-projects.vercel.app',
  'https://lodgeledger-tz-git-main-dmbazzas-projects.vercel.app',
])

export function lodgeIdFromQr(raw: string, currentOrigin: string): string | null {
  try {
    if (!raw || raw.length > 2048) return null
    const url = new URL(raw.trim())
    if (url.username || url.password) return null
    if (url.origin !== currentOrigin && !productionOrigins.has(url.origin)) return null
    const match = /^\/guest\/([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/?$/i.exec(url.pathname)
    return match?.[1].toLowerCase() ?? null
  } catch {
    return null
  }
}
