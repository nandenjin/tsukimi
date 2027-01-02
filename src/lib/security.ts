/**
 * Determine whether the given URL is a secure context where clipboard access is allowed
 */
export const isSecurePageUrl = (url?: string): boolean => {
  if (!url) return false

  try {
    const { protocol, hostname } = new URL(url)

    if (protocol === 'https:') return true
    if (protocol !== 'http:') return false

    // Browsers treat loopback addresses as secure contexts
    return (
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname === '127.0.0.1' ||
      hostname === '[::1]'
    )
  } catch {
    return false
  }
}
