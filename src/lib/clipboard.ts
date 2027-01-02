/** Copy text to clipboard, falling back to `execCommand` when the async API is unavailable */
export const writeToClipboard = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const activeElement = document.activeElement

    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.focus()
    textarea.select()

    let succeeded: boolean
    try {
      succeeded = document.execCommand('copy')
    } catch {
      succeeded = false
    }

    document.body.removeChild(textarea)
    if (activeElement instanceof HTMLElement) activeElement.focus()

    return succeeded
  }
}
