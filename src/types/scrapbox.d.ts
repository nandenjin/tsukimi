/** @see https://github.com/scrapbox-jp/types */

/**
 * Event emitter interface. (local definition in the project)
 */
interface EventEmitter {
  on(event: string, listener: (...args: unknown[]) => void): this
  once(event: string, listener: (...args: unknown[]) => void): this
}

/**
 * A line in a page. Exposed at `scrapbox.Page.lines`.
 */
export type Line = {
  id: string
  text: string
  userId: string
  created: string
  updated: string
  section: {
    number: number
    start: boolean
    end: boolean
  }
}

/**
 * Layout ids of page.
 *
 * @see https://github.com/scrapbox-jp/types/blob/main/layout.ts
 */
export type Layout = 'page' | 'project' | 'stream'

export type Page<T extends Layout> = {
  get lines(): T extends 'page' ? Line[] : null
  get title(): T extends 'page' ? string : null
  get id(): T extends 'page' ? string : null
}

/**
 * Scrapbox project
 */
export type Project = {
  get pages(): (Page<'page'> & {
    exists: boolean
    updated: number
    image?: string
    titleLc: string
    titleLengthForSort: number
  })[]
}

/**
 * Popup Menu shown on text selection in the editor.
 *
 * @see https://scrapbox.io/scrapboxlab/Popup_Menu%E3%81%AB%E3%83%9C%E3%82%BF%E3%83%B3%E3%82%92%E8%BF%BD%E5%8A%A0%E3%81%99%E3%82%8B
 */
export type PopupMenu = {
  addButton(button: {
    /** Label, or a function returning it. Returning undefined disables the button. */
    title: string | ((selection: string) => string | undefined)
    /** Returning a string replaces the selection and closes the menu. undefined keeps it open. */
    onClick: (selection: string) => string | undefined
  }): void
}

/**
 * Type of `window.scrapbox`.
 */
export type Scrapbox = EventEmitter & {
  Page: Page<Layout>
  Project: Project
  PopupMenu: PopupMenu
}

declare global {
  const scrapbox: readonly Scrapbox
}
