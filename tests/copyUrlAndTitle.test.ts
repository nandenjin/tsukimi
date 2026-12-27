import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { registerCopyUrlAndTitle } from '../src/background/features/copyUrlAndTitle.ts'
import { isSecurePageUrl } from '../src/lib/security.ts'

type ClickListener = (
  info: chrome.contextMenus.OnClickData,
  tab?: chrome.tabs.Tab
) => void

type Injection = { target: { tabId: number }; func: () => void }

type MenuItemOptions = {
  id: string
  title: string
  contexts: string[]
  documentUrlPatterns?: string[]
}

let clickListener: ClickListener | undefined
let injections: Injection[] = []
let menuItems: MenuItemOptions[] = []

const mockChrome = {
  contextMenus: {
    create: (options: MenuItemOptions) => {
      menuItems.push(options)
    },
    onClicked: {
      addListener: (listener: ClickListener) => {
        clickListener = listener
      },
    },
  },
  scripting: {
    executeScript: (injection: Injection) => {
      injections.push(injection)
    },
  },
}

const clickMenuItem = (url: string | undefined, pageUrl?: string) => {
  assert.ok(clickListener, 'click listener should be registered')
  clickListener(
    {
      menuItemId: 'copy-url-and-title',
      pageUrl,
    } as chrome.contextMenus.OnClickData,
    { id: 1, url } as chrome.tabs.Tab
  )
}

const originalChrome = (globalThis as { chrome?: unknown }).chrome

beforeEach(() => {
  clickListener = undefined
  injections = []
  menuItems = []
  ;(globalThis as { chrome?: unknown }).chrome = mockChrome
  registerCopyUrlAndTitle()
})

afterEach(() => {
  ;(globalThis as { chrome?: unknown }).chrome = originalChrome
})

describe('isSecurePageUrl', () => {
  it('allows HTTPS pages', () => {
    assert.equal(isSecurePageUrl('https://example.com/path'), true)
  })

  it('allows loopback HTTP pages', () => {
    assert.equal(isSecurePageUrl('http://localhost:3000/'), true)
    assert.equal(isSecurePageUrl('http://sub.localhost:3000/'), true)
    assert.equal(isSecurePageUrl('http://127.0.0.1:3000/'), true)
    assert.equal(isSecurePageUrl('http://[::1]:3000/'), true)
  })

  it('rejects non-secure HTTP pages', () => {
    assert.equal(isSecurePageUrl('http://example.com/path'), false)
    assert.equal(isSecurePageUrl('http://192.168.0.1/'), false)
  })

  it('rejects browser-internal and file pages', () => {
    assert.equal(isSecurePageUrl('chrome://extensions/'), false)
    assert.equal(isSecurePageUrl('file:///index.html'), false)
  })

  it('rejects missing or invalid URLs', () => {
    assert.equal(isSecurePageUrl(undefined), false)
    assert.equal(isSecurePageUrl('not a url'), false)
  })
})

describe('Copy URL and Title context menu', () => {
  it('restricts the menu to secure URL patterns', () => {
    assert.deepEqual(menuItems[0].documentUrlPatterns, [
      'https://*/*',
      'http://localhost/*',
      'http://*.localhost/*',
      'http://127.0.0.1/*',
    ])
  })

  it('does not run on HTTP pages', () => {
    clickMenuItem('http://example.com/')
    assert.equal(injections.length, 0)
  })

  it('runs on HTTPS pages', () => {
    clickMenuItem('https://example.com/')
    assert.equal(injections.length, 1)
    assert.deepEqual(injections[0].target, { tabId: 1 })
  })

  it('runs on secure loopback HTTP pages', () => {
    clickMenuItem('http://localhost:3000/')
    assert.equal(injections.length, 1)
  })

  it('uses info.pageUrl when tab.url is missing', () => {
    clickMenuItem(undefined, 'https://example.com/')
    assert.equal(injections.length, 1)
  })

  it('does not run with non-secure info.pageUrl when tab.url is missing', () => {
    clickMenuItem(undefined, 'http://example.com/')
    assert.equal(injections.length, 0)
  })

  it('does not copy in a non-secure page context', () => {
    clickMenuItem('https://example.com/')
    let copied = false
    const originalWindow = (globalThis as { window?: unknown }).window
    const originalNavigator = Object.getOwnPropertyDescriptor(
      globalThis,
      'navigator'
    )
    ;(globalThis as { window?: unknown }).window = {
      isSecureContext: false,
      focus: () => {},
    }
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        clipboard: {
          writeText: () => {
            copied = true
          },
        },
      },
      configurable: true,
    })
    try {
      injections[0].func()
    } finally {
      ;(globalThis as { window?: unknown }).window = originalWindow
      if (originalNavigator) {
        Object.defineProperty(globalThis, 'navigator', originalNavigator)
      }
    }
    assert.equal(copied, false)
  })

  it('copies URL and title in a secure page context', () => {
    clickMenuItem('https://example.com/')
    let copied: string | undefined
    const originalWindow = (globalThis as { window?: unknown }).window
    const originalDocument = (globalThis as { document?: unknown }).document
    const originalLocation = Object.getOwnPropertyDescriptor(
      globalThis,
      'location'
    )
    const originalNavigator = Object.getOwnPropertyDescriptor(
      globalThis,
      'navigator'
    )
    ;(globalThis as { window?: unknown }).window = {
      isSecureContext: true,
      focus: () => {},
    }
    ;(globalThis as { document?: unknown }).document = {
      querySelector: () => null,
      title: 'Example Title',
      hasFocus: () => true,
      body: { focus: () => {} },
    }
    Object.defineProperty(globalThis, 'location', {
      value: { href: 'https://example.com/' },
      configurable: true,
    })
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        clipboard: {
          writeText: (text: string) => {
            copied = text
          },
        },
      },
      configurable: true,
    })
    try {
      injections[0].func()
    } finally {
      ;(globalThis as { window?: unknown }).window = originalWindow
      ;(globalThis as { document?: unknown }).document = originalDocument
      if (originalLocation) {
        Object.defineProperty(globalThis, 'location', originalLocation)
      } else {
        delete (globalThis as { location?: unknown }).location
      }
      if (originalNavigator) {
        Object.defineProperty(globalThis, 'navigator', originalNavigator)
      }
    }
    assert.equal(copied, '[Example Title https://example.com/]')
  })
})
