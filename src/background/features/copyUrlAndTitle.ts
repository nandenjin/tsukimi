/**
 * @file Provide context menu item to copy URL and Title of the page
 */

import { isSecurePageUrl } from '../../lib/security.ts'

/** Registration id for context menu item */
const CONTEXT_MENU_ITEM_ID = 'copy-url-and-title'

/** Copy URL and Title of the page in the tab, if the page is a secure context */
const copyUrlAndTitle = (tab: chrome.tabs.Tab, pageUrl = tab.url) => {
  // Clipboard access is prohibited on non-secure pages
  if (!isSecurePageUrl(pageUrl)) {
    console.warn('Copy URL and Title is not available on non-secure pages')
    return
  }

  /** Id of current tab */
  const tabId = tab.id
  if (!tabId) {
    console.error('Failed to get tabId')
    return
  }

  // Exec script via chrome.scripting
  chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      // Clipboard access is prohibited on non-secure pages
      if (!window.isSecureContext) {
        console.warn('Copy URL and Title is not available on non-secure pages')
        return
      }

      /** Get URL of the page. Use canonical URL if exists
       *
       * **ℹ️ Must be called in page context**
       */
      const getPageURL = () => {
        const canonical = document.querySelector('link[rel="canonical"]')

        // Use canonical URL if exists
        if (canonical) {
          return canonical.getAttribute('href')
        }
        // Otherwise, use location.href
        else {
          return location.href
        }
      }

      /** Get title of the page. Use OGP title and site name if exists
       *
       * **ℹ️ Must be called in page context**
       */
      const getPageTitle = () => {
        const ogTitle = document
          .querySelector('meta[property="og:title"]')
          ?.getAttribute('content')
        const ogSiteName = document
          .querySelector('meta[property="og:site_name"]')
          ?.getAttribute('content')

        // Use OGP title and site name if exists
        if (ogTitle && ogSiteName) {
          // If the title already contains the site name, use the title only
          if (ogTitle.includes(ogSiteName)) {
            return ogTitle
          }
          // Otherwise, use both title and site name
          else {
            return `${ogTitle} - ${ogSiteName}`
          }
        }
        // Otherwise, use document.title
        else {
          return document.title
        }
      }

      const url = getPageURL()
      const title = getPageTitle()

      // Check if the document has focus
      if (!document.hasFocus()) {
        // Attempt to focus the document
        window.focus()
        document.body.focus()
      }

      // Copy URL and Title
      navigator.clipboard.writeText(`[${title} ${url}]`)
      console.log('Copied URL and Title')
    },
  })
}

/** Register context menu item and its handler */
export const registerCopyUrlAndTitle = () => {
  // Create context menu item
  chrome.contextMenus.create({
    id: CONTEXT_MENU_ITEM_ID,
    title: 'Copy URL and Title',
    contexts: ['page'],
    documentUrlPatterns: [
      'https://*/*',
      'http://localhost/*',
      'http://*.localhost/*',
      'http://127.0.0.1/*',
    ],
  })

  // Add event handler
  chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    // Check the clicked item
    if (info.menuItemId !== CONTEXT_MENU_ITEM_ID) return

    if (!tab) {
      console.error('Failed to get tab')
      return
    }

    copyUrlAndTitle(tab, info.pageUrl ?? tab.url)
  })
}
