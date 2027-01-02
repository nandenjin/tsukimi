import {
  parse,
  type Block,
  type CodeBlock,
  type Node as ScrapboxNode,
  type Table,
} from '@progfay/scrapbox-parser'

type LineBlock = Extract<Block, { type: 'line' }>

export type ConvertOptions = {
  /** Project name used to build page links */
  project: string
  /** Origin used to build page links. Defaults to `https://cosen.se`. */
  origin?: string
  /** Whether the first line is the page title */
  hasTitle?: boolean
  /** Per-source-line flags of `Line.section.start`. Derived from blank lines if omitted. */
  sectionStarts?: boolean[]
}

/** Link target info passed down to the renderers */
type Project = { origin: string; name: string }

/** Convert Cosense (Scrapbox) notation text into Markdown */
export const scrapboxToMarkdown = (
  text: string,
  options: ConvertOptions
): string => {
  const { origin = 'https://cosen.se', hasTitle = false } = options
  const project: Project = { origin, name: options.project }
  const lines = text.split('\n')
  const sectionStarts =
    options.sectionStarts ?? buildSectionStarts(lines, hasTitle)

  const chunks: string[] = []

  let bodyStartIdx = 0
  if (hasTitle) {
    const [titleBlock] = parse(lines[0] ?? '', { hasTitle: true })
    if (titleBlock?.type === 'title') {
      chunks.push(`# ${escapeMarkdown(titleBlock.text.trim())}`)
    }
    bodyStartIdx = 1
  }

  // Section boundaries among the body lines. `bodyStartIdx` is always forced in even when it's
  // not a genuine section start (e.g. a selection beginning mid-section).
  const boundaries: number[] = []
  for (let i = bodyStartIdx; i < lines.length; i++) {
    if (i === bodyStartIdx || sectionStarts[i]) boundaries.push(i)
  }

  // Parsed section by section, not as one whole body: this way the first block of each parse
  // result is guaranteed to be that section's heading line, with no need to map parser blocks
  // back to source line numbers (which isn't reliable — e.g. an empty `code:a.js` block's
  // `content` doesn't reveal how many source lines it consumed).
  for (let s = 0; s < boundaries.length; s++) {
    const start = boundaries[s]
    const end = s + 1 < boundaries.length ? boundaries[s + 1] : lines.length
    const sectionText = lines.slice(start, end).join('\n')
    const blocks = parse(sectionText, { hasTitle: false })
    const isHeadingSection = sectionStarts[start] === true
    chunks.push(...renderBlocks(blocks, isHeadingSection, project))
  }

  const raw = chunks.filter((chunk) => chunk !== '').join('\n\n')
  return `${raw.replace(/\n{3,}/g, '\n\n').trim()}\n`
}

/**
 * Fallback for when real `Line.section.start` flags aren't available. Approximate: can't
 * distinguish a blank line inside a `code:`/`table:` block from a real section break.
 */
const buildSectionStarts = (lines: string[], hasTitle: boolean): boolean[] =>
  lines.map((line, i) => {
    if (i === 0) return hasTitle
    const isBlank = line.trim() === ''
    const prevBlank = lines[i - 1].trim() === ''
    return !isBlank && prevBlank
  })

/** Render one section's parser blocks into Markdown chunks, later joined with blank lines. */
const renderBlocks = (
  blocks: Block[],
  isHeadingSection: boolean,
  project: Project
): string[] => {
  const chunks: string[] = []
  let currentList: string[] | null = null

  const flushList = () => {
    if (currentList && currentList.length > 0)
      chunks.push(currentList.join('\n'))
    currentList = null
  }

  blocks.forEach((block, idx) => {
    if (block.type === 'title') return

    if (block.type === 'codeBlock') {
      flushList()
      chunks.push(codeBlockToMarkdown(block))
      return
    }

    if (block.type === 'table') {
      flushList()
      chunks.push(tableToMarkdown(block, project))
      return
    }

    if (idx === 0 && isHeadingSection && block.indent === 0) {
      flushList()
      chunks.push(headingLineToMarkdown(block, project))
      return
    }

    const ordered = detectOrderedLine(block)

    if (block.indent >= 1) {
      // Cosense indent 1 is the least-nested list level, hence `indent - 1`.
      const spaces = ' '.repeat((block.indent - 1) * 2)
      currentList ??= []
      currentList.push(
        ordered
          ? `${spaces}${ordered.number}. ${nodesToMarkdown(ordered.nodes, project)}`
          : `${spaces}- ${nodesToMarkdown(block.nodes, project)}`
      )
      return
    }

    if (block.nodes.length === 1 && block.nodes[0].type === 'quote') {
      flushList()
      chunks.push(`> ${nodesToMarkdown(block.nodes[0].nodes, project)}`)
      return
    }

    if (ordered) {
      currentList ??= []
      currentList.push(
        `${ordered.number}. ${nodesToMarkdown(ordered.nodes, project)}`
      )
      return
    }

    flushList()
    chunks.push(nodesToMarkdown(block.nodes, project, true))
  })

  flushList()
  return chunks
}

/**
 * Detect an ordered-list line and split out its number and content nodes. Covers both the
 * parser-native `numberList` node (`1. foo`) and `1) foo`, which the parser has no concept of
 * and leaves as an ordinary line of plain text — so that prefix is stripped by hand here.
 */
const detectOrderedLine = (
  block: LineBlock
): { number: number; nodes: ScrapboxNode[] } | null => {
  const [first, ...rest] = block.nodes
  if (!first) return null

  if (first.type === 'numberList' && block.nodes.length === 1) {
    return { number: first.number, nodes: first.nodes }
  }

  if (first.type === 'plain') {
    const match = first.text.match(/^(\d+)\)\s?/)
    if (match) {
      const strippedText = first.text.slice(match[0].length)
      const nodes: ScrapboxNode[] =
        strippedText === '' ? rest : [{ ...first, text: strippedText }, ...rest]
      return { number: Number.parseInt(match[1], 10), nodes }
    }
  }

  return null
}

const headingLineToMarkdown = (block: LineBlock, project: Project): string =>
  `## ${headingNodesToMarkdown(block.nodes, project).trim()}`

/**
 * Unwraps `[[ ]]` and asterisk-bold decoration on a heading line, since both are just visual
 * emphasis conventionally used for headings, not semantic bold — so `[[foo]]` and `[* foo]`
 * both come out as `## foo` rather than `## **foo**`.
 */
const headingNodesToMarkdown = (
  nodes: ScrapboxNode[],
  project: Project
): string =>
  nodes
    .map((node) => {
      if (node.type === 'strong')
        return headingNodesToMarkdown(node.nodes, project)
      if (
        node.type === 'decoration' &&
        node.decos.some((deco) => deco.startsWith('*-'))
      ) {
        return headingNodesToMarkdown(node.nodes, project)
      }
      return nodeToMarkdown(node, project, false)
    })
    .join('')

/**
 * `atLineStart` is only ever passed for a plain paragraph's first node. List/heading/quote
 * lines already start with a marker of their own, so a `plain` node there is never truly at the
 * start of the rendered line and needs no extra escaping (see {@link escapeMarkdown}).
 */
const nodesToMarkdown = (
  nodes: ScrapboxNode[],
  project: Project,
  atLineStart = false
): string =>
  nodes
    .map((node, i) => nodeToMarkdown(node, project, atLineStart && i === 0))
    .join('')

const nodeToMarkdown = (
  node: ScrapboxNode,
  project: Project,
  atLineStart: boolean
): string => {
  switch (node.type) {
    case 'plain':
      return escapeMarkdown(node.text, atLineStart)

    case 'blank':
      return node.text

    case 'numberList':
      return node.raw

    case 'link': {
      // `content` is always empty for internal links, so `href` (the raw page name) is used as
      // both link text and URL source.
      if (node.pathType === 'relative') {
        return `[${node.href}](${buildPageUrl(project, node.href)})`
      }
      if (node.pathType === 'root') {
        return `[${node.href}](${project.origin}${encodeScrapboxPath(node.href)})`
      }
      return node.content ? `[${node.content}](${node.href})` : `<${node.href}>`
    }

    case 'hashTag':
      return `[#${node.href}](${buildPageUrl(project, node.href)})`

    case 'image':
      return node.link ? `[![](${node.src})](${node.link})` : `![](${node.src})`

    case 'strongImage':
      return `![](${node.src})`

    case 'icon':
    case 'strongIcon': {
      // Empty `path` (e.g. `[.icon]`) has no title to build a link from, so fall back to the
      // source text as-is.
      if (!node.path) return node.raw
      const url =
        node.pathType === 'root'
          ? `${project.origin}${encodeScrapboxPath(node.path)}`
          : buildPageUrl(project, node.path)
      return `[${node.path}](${url})`
    }

    case 'decoration': {
      let inner = nodesToMarkdown(node.nodes, project)
      for (const deco of node.decos) {
        if (deco.startsWith('*-')) inner = `**${inner}**`
        else if (deco === '/') inner = `*${inner}*`
        else if (deco === '-') inner = `~~${inner}~~`
      }
      return inner
    }

    case 'strong':
      return `**${nodesToMarkdown(node.nodes, project)}**`

    case 'code':
      return wrapInlineCode(node.text)

    case 'formula':
      return `$${node.formula}$`

    case 'commandLine':
      return wrapInlineCode(`${node.symbol} ${node.text}`)

    case 'quote':
      return `> ${nodesToMarkdown(node.nodes, project)}`

    case 'googleMap':
      return node.place ? `[${node.place}](${node.url})` : `<${node.url}>`

    case 'helpfeel':
      return node.text.replace(/^\?\s?/, '')
  }
}

const wrapInlineCode = (text: string): string => {
  const backtickRuns = text.match(/`+/g)
  const longestRun = backtickRuns
    ? Math.max(...backtickRuns.map((run) => run.length))
    : 0
  const fence = '`'.repeat(longestRun + 1)
  // A leading/trailing backtick in the text would otherwise visually merge with the fence.
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : ''
  return `${fence}${pad}${text}${pad}${fence}`
}

const codeBlockToMarkdown = (block: CodeBlock): string => {
  // The parser has already stripped the block's base indent from `content` (while keeping any
  // deeper relative indentation), so it's used as-is here without reprocessing.
  const match = block.fileName.match(/\.([A-Za-z0-9]+)$/)
  const lang = match ? match[1] : ''
  return `\`\`\`${lang}\n${block.content}\n\`\`\``
}

const tableToMarkdown = (block: Table, project: Project): string => {
  const rows = block.cells
  if (rows.length === 0) return ''

  const toCell = (nodes: ScrapboxNode[]) =>
    nodesToMarkdown(nodes, project).replace(/\|/g, '\\|').replace(/\n/g, ' ')

  const colCount = rows[0].length
  const padRow = (cells: string[]) => {
    while (cells.length < colCount) cells.push('')
    return cells
  }

  const header = padRow(rows[0].map(toCell))
  const lines = [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
  ]
  for (const row of rows.slice(1)) {
    lines.push(`| ${padRow(row.map(toCell)).join(' | ')} |`)
  }
  return lines.join('\n')
}

/** Cosense's own URLs encode spaces in page titles as `_`, not `%20` */
const buildPageUrl = (project: Project, title: string): string =>
  `${project.origin}/${project.name}/${encodeURIComponent(title).replace(/%20/g, '_')}`

const encodeScrapboxPath = (path: string): string =>
  path
    .split('/')
    .map((segment) =>
      segment === '' ? '' : encodeURIComponent(segment).replace(/%20/g, '_')
    )
    .join('/')

/**
 * `atLineStart` escapes `# - + N.` in addition, since those are only significant to Markdown
 * as line-start markers — plain-text occurrences elsewhere don't need it.
 */
const escapeMarkdown = (text: string, atLineStart = false): string => {
  let escaped = text.replace(/[\\`*_[\]<>]/g, (char) => `\\${char}`)

  if (atLineStart) {
    escaped = escaped
      .replace(/^#/, '\\#')
      .replace(/^-/, '\\-')
      .replace(/^\+/, '\\+')
      .replace(/^(\d+)\./, '$1\\.')
  }

  return escaped
}
