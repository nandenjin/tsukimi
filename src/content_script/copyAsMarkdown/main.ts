import { writeToClipboard } from '@/lib/clipboard'
import { getCursorPosition } from '@/lib/editor'
import { scrapboxToMarkdown } from '@/lib/markdown/scrapboxToMarkdown'
import { waitOnReady } from '@/lib/setup'

await waitOnReady()

const TOAST_ID = 'tsukimi-copy-as-markdown-toast'

const showToast = (message: string) => {
  document.getElementById(TOAST_ID)?.remove()

  const toast = document.createElement('div')
  toast.id = TOAST_ID
  toast.textContent = message
  Object.assign(toast.style, {
    position: 'fixed',
    bottom: '24px',
    left: '50%',
    transform: 'translateX(-50%)',
    padding: '8px 16px',
    borderRadius: '4px',
    background: 'rgba(0, 0, 0, 0.8)',
    color: '#fff',
    fontSize: '14px',
    zIndex: '10000',
    pointerEvents: 'none',
  })
  document.body.appendChild(toast)

  setTimeout(() => toast.remove(), 1500)
}

const getProjectName = () => location.pathname.split('/')[1] ?? ''

/**
 * Resolve the selected text against `scrapbox.Page.lines` to recover raw indentation and
 * section info that the plain selection string loses. Falls back to the selection itself
 * when no matching range is found.
 */
const resolveSelection = (
  selection: string
): { text: string; hasTitle: boolean; sectionStarts?: boolean[] } => {
  const selectionLines = selection.split('\n')
  const trimmedSelectionLines = selectionLines.map((line) => line.trim())
  const pageLines = scrapbox.Page.lines

  if (!pageLines || pageLines.length === 0) {
    return { text: selection, hasTitle: false }
  }

  const candidates: number[] = []
  for (
    let start = 0;
    start + selectionLines.length <= pageLines.length;
    start++
  ) {
    let matched = true
    for (let k = 0; k < selectionLines.length; k++) {
      if (pageLines[start + k].text.trim() !== trimmedSelectionLines[k]) {
        matched = false
        break
      }
    }
    if (matched) candidates.push(start)
  }

  if (candidates.length === 0) {
    return {
      text: selection,
      hasTitle: pageLines[0]?.text.trim() === trimmedSelectionLines[0],
    }
  }

  let bestStart = candidates[0]
  if (candidates.length > 1) {
    const { lineId } = getCursorPosition()
    const cursorIdx = lineId
      ? pageLines.findIndex((line) => line.id === lineId)
      : -1
    if (cursorIdx !== -1) {
      bestStart = candidates.reduce((best, candidate) =>
        Math.abs(candidate - cursorIdx) < Math.abs(best - cursorIdx)
          ? candidate
          : best
      )
    }
  }

  const matchedLines = pageLines.slice(
    bestStart,
    bestStart + selectionLines.length
  )
  return {
    text: matchedLines.map((line) => line.text).join('\n'),
    hasTitle: bestStart === 0,
    sectionStarts: matchedLines.map((line) => line.section.start),
  }
}

scrapbox.PopupMenu.addButton({
  title: 'Copy as Markdown',
  onClick: (selection) => {
    const { text, hasTitle, sectionStarts } = resolveSelection(selection)
    const markdown = scrapboxToMarkdown(text, {
      origin: location.origin,
      project: getProjectName(),
      hasTitle,
      sectionStarts,
    })

    void writeToClipboard(markdown).then((succeeded) => {
      showToast(succeeded ? 'Copied!' : 'Failed to copy')
    })

    return undefined
  },
})
