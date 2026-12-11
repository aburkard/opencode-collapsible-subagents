import { createEffect, onCleanup } from "solid-js"
import type { ServerRef, SetupContext } from "@opencode/plugin/gui"
import type { definition } from "./definition.js"

const MAX_PERSISTED_EXPANDED = 200
const TOGGLE_ATTR = "data-cs-toggle"
const HIDDEN_ATTR = "data-cs-sub-hidden"
const STALE_SPINNER_ATTR = "data-cs-stale-spinner"
const KEY_ATTR = "data-cs-key"

const FALLBACK_TITLE = /^(New session|Child session) - \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

export type SessionData = ServerRef["data"]["session"]
export type SessionInfo = ReturnType<SessionData["list"]>[number]

export type SidebarSubagentGroup = {
  readonly key: string
  readonly kind: "tab" | "recent"
  readonly parentTitle: string
  readonly headerEl: HTMLElement
  readonly insertBeforeEl: Element | null
  readonly children: readonly HTMLElement[]
  readonly hasRunning: boolean
  readonly hasActiveChild: boolean
}

export type ChildRowMatch = {
  readonly label: string
  readonly depth: number
}

/** Parses OpenCode's `data-tab-key` (`<server>\n/server/<b64>/session/<id>`) into server & session IDs. */
export function parseTabKey(tabKey: string): { readonly serverId: string; readonly sessionId: string } | undefined {
  const nl = tabKey.indexOf("\n")
  if (nl <= 0) return undefined
  const serverId = tabKey.slice(0, nl)
  const href = tabKey.slice(nl + 1)
  const marker = "/session/"
  const idx = href.lastIndexOf(marker)
  if (idx === -1) return undefined
  const raw = href.slice(idx + marker.length).split(/[?#]/)[0] ?? ""
  if (!raw) return undefined
  try {
    return { serverId, sessionId: decodeURIComponent(raw) }
  } catch {
    return { serverId, sessionId: raw }
  }
}

/** Mirrors OpenCode's `sessionLabel` / `displayLabel` so DOM `title` attributes match store entries exactly. */
export function displayLabel(info: { readonly title?: string; readonly parentID?: string }): string {
  if (!info.title) return info.parentID ? "Child session" : "New session"
  return info.title.match(FALLBACK_TITLE)?.[1] ?? info.title
}

/** Extracts the 1-based nesting depth from `ProjectSessionRow`'s `padding-inline-start: calc(2rem + Npx)`. */
export function parseChildDepth(el: HTMLElement): number {
  const raw = el.style?.paddingInlineStart || el.getAttribute("style") || ""
  const match = raw.match(/(\d+(?:\.\d+)?)px/i)
  if (!match) return 1
  const px = Number.parseFloat(match[1]!)
  return Number.isFinite(px) && px > 0 ? Math.max(1, Math.round(px / 14)) : 1
}

/** Pure helper: whether a collapsible parent group should currently be expanded. */
export function isGroupExpanded(
  key: string,
  hasActiveChild: boolean,
  expanded: ReadonlySet<string>,
  forceCollapsed: ReadonlySet<string>,
): boolean {
  if (expanded.has(key)) return true
  if (hasActiveChild && !forceCollapsed.has(key)) return true
  return false
}

/** Pure helper: computes the next persisted expanded list & force-collapsed override on toggle click. */
export function toggleGroupState(
  key: string,
  currentlyExpanded: boolean,
  hasActiveChild: boolean,
  expandedList: readonly string[],
  forceCollapsed: ReadonlySet<string>,
): { readonly expanded: string[]; readonly forceCollapsed: Set<string> } {
  const nextForce = new Set(forceCollapsed)
  if (currentlyExpanded) {
    if (hasActiveChild) nextForce.add(key)
    else nextForce.delete(key)
    return {
      expanded: expandedList.filter((item) => item !== key),
      forceCollapsed: nextForce,
    }
  }
  nextForce.delete(key)
  const deduped = expandedList.filter((item) => item !== key)
  deduped.push(key)
  if (deduped.length > MAX_PERSISTED_EXPANDED) {
    deduped.splice(0, deduped.length - MAX_PERSISTED_EXPANDED)
  }
  return { expanded: deduped, forceCollapsed: nextForce }
}

export type SessionStatusReader = {
  list(): readonly SessionInfo[]
  status(id: string): "idle" | "running"
  pending?: { list(id: string): ReadonlyArray<{ readonly type: string }> }
}

type DescendantEntry = {
  readonly id: string
  readonly label: string
  readonly depth: number
  readonly subtreeBusy: boolean
}

function isDirectlyBusy(data: SessionStatusReader, id: string): boolean {
  if (data.status(id) === "running") return true
  return data.pending?.list(id).some((item) => item.type !== "synthetic") ?? false
}

/**
 * Builds the ordered list of unarchived descendants under `parentID` (matching OpenCode's
 * `sidebar-view.ts` DFS order) and computes each descendant's OWN subtree busy status
 * (true only when that subagent or one of its own grandchildren is busy—never its parent or siblings).
 */
export function buildDescendantBusyList(data: SessionStatusReader, parentID: string): DescendantEntry[] {
  const byParent = new Map<string, SessionInfo[]>()
  for (const info of data.list()) {
    if (!info.parentID || info.time.archived !== undefined) continue
    const list = byParent.get(info.parentID)
    if (list) list.push(info)
    else byParent.set(info.parentID, [info])
  }

  const out: DescendantEntry[] = []
  const seen = new Set<string>([parentID])

  const walk = (id: string, depth: number): boolean => {
    const kids = byParent.get(id)
    if (!kids || kids.length === 0) return false
    const sorted = [...kids].sort((a, b) => b.time.updated - a.time.updated || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    let anyBusy = false
    for (const kid of sorted) {
      if (seen.has(kid.id)) continue
      seen.add(kid.id)
      const index = out.length
      out.push({ id: kid.id, label: displayLabel(kid), depth, subtreeBusy: false })
      const childBusy = walk(kid.id, depth + 1)
      const busy = isDirectlyBusy(data, kid.id) || childBusy
      out[index] = { id: kid.id, label: displayLabel(kid), depth, subtreeBusy: busy }
      if (busy) anyBusy = true
    }
    return anyBusy
  }

  walk(parentID, 1)
  return out
}

/**
 * Matches rendered DOM child rows against `parentID`'s real descendants in the session store.
 * Returns `boolean | undefined` per child row (`true` = genuinely running, `false` = idle/done,
 * `undefined` = unmatched so caller leaves the native indicator untouched).
 */
export function resolveChildBusyStates(
  data: SessionStatusReader,
  parentID: string,
  domChildren: readonly ChildRowMatch[],
): Array<boolean | undefined> {
  const descendants = buildDescendantBusyList(data, parentID)
  if (descendants.length === 0) return domChildren.map(() => undefined)

  const used = new Set<number>()
  return domChildren.map((child) => {
    let idx = descendants.findIndex(
      (entry, i) => !used.has(i) && entry.label === child.label && entry.depth === child.depth,
    )
    if (idx === -1) {
      idx = descendants.findIndex((entry, i) => !used.has(i) && entry.label === child.label)
    }
    if (idx === -1) return undefined
    used.add(idx)
    return descendants[idx]!.subtreeBusy
  })
}

function hasChildIndent(el: HTMLElement): boolean {
  const inline = el.style?.paddingInlineStart
  if (inline && inline.trim().length > 0) return true
  const rawStyle = el.getAttribute("style")
  return Boolean(rawStyle && /padding-inline-start\s*:/i.test(rawStyle))
}

function isRowRunningDom(el: Element): boolean {
  return el.querySelector('[data-component="activity-ring"]') !== null
}

function isRowActive(el: Element): boolean {
  return el.getAttribute("aria-current") === "page" || el.getAttribute("data-state") === "pressed"
}

function readRowTitle(el: HTMLElement): string {
  return el.getAttribute("title")?.trim() || el.querySelector(".truncate")?.textContent?.trim() || ""
}

function recentParentKey(el: HTMLElement, container: Element): string {
  const title = readRowTitle(el)
  let cursor: Element | null = el.previousElementSibling
  while (cursor && cursor.parentElement === container) {
    if (!cursor.hasAttribute("data-titlebar-tab-action") && !cursor.hasAttribute("data-titlebar-tab-slot")) {
      const heading = cursor.textContent?.trim()
      if (heading) return `recent:${heading}\n${title}`
    }
    cursor = cursor.previousElementSibling
  }
  return `recent:${title}`
}

/**
 * Scans OpenCode's vertical Customize sidebar DOM for parent rows that have native subagent rows
 * rendered beneath them (both open tabs via `tabFooter` and recent sessions via `GroupFooter`).
 */
export function collectSidebarGroups(root: ParentNode): SidebarSubagentGroup[] {
  const groups: SidebarSubagentGroup[] = []
  const sidebars = root.querySelectorAll('[data-slot="vertical-tabs"]')

  for (const sidebar of sidebars) {
    // 1. Open tabs (`SessionTabSlot` -> `HoverCard.Trigger` -> `TabNavItem[data-titlebar-tab]`,
    //    plus `<button data-titlebar-tab-action>` subagent rows rendered by `tabFooter` inside the slot).
    const slots = sidebar.querySelectorAll<HTMLElement>('[data-titlebar-tab-slot][data-orientation="vertical"]')
    for (const slot of slots) {
      const tabKey = slot.getAttribute("data-tab-key")
      if (!tabKey) continue
      // TabNavItem is wrapped in `div[data-component="session-tab-popover-trigger"]`, not a direct child.
      const headerEl = slot.querySelector<HTMLElement>("[data-titlebar-tab]")
      if (!headerEl) continue

      const children = Array.from(slot.querySelectorAll<HTMLElement>("[data-titlebar-tab-action]")).filter(
        (child) => !headerEl.contains(child),
      )
      if (children.length === 0) continue

      const labelEl = headerEl.querySelector('[data-slot="tab-label"]')
      const closeEl = headerEl.querySelector('[data-slot="tab-close"]')
      const parentTitle = headerEl.querySelector('[data-slot="tab-title"]')?.textContent?.trim() || ""
      groups.push({
        key: tabKey,
        kind: "tab",
        parentTitle,
        headerEl,
        insertBeforeEl: labelEl ?? closeEl,
        children,
        hasRunning: children.some(isRowRunningDom),
        hasActiveChild: children.some(isRowActive),
      })
    }

    // 2. Closed/recent parent sessions (outside `[data-titlebar-tab-slot]`, in `[data-titlebar-tab-list]` or `[data-tab-group]`).
    const containers = new Set<Element>()
    for (const action of sidebar.querySelectorAll("[data-titlebar-tab-action]")) {
      if (action.closest("[data-titlebar-tab-slot]")) continue
      if (action.parentElement) containers.add(action.parentElement)
    }

    for (const container of containers) {
      const direct = Array.from(container.children)
      for (let i = 0; i < direct.length; i++) {
        const el = direct[i] as HTMLElement | undefined
        if (!el || !el.hasAttribute("data-titlebar-tab-action")) continue
        if (hasChildIndent(el)) continue

        const children: HTMLElement[] = []
        let j = i + 1
        while (j < direct.length) {
          const next = direct[j] as HTMLElement | undefined
          if (!next || !next.hasAttribute("data-titlebar-tab-action")) break
          if (!hasChildIndent(next)) break
          children.push(next)
          j++
        }
        if (children.length === 0) continue

        const insertBeforeEl = el.lastElementChild
        groups.push({
          key: recentParentKey(el, container),
          kind: "recent",
          parentTitle: readRowTitle(el),
          headerEl: el,
          insertBeforeEl,
          children,
          hasRunning: children.some(isRowRunningDom),
          hasActiveChild: children.some(isRowActive),
        })
        i = j - 1
      }
    }
  }

  return groups
}

function chevronSvg(expanded: boolean): string {
  return expanded
    ? '<svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.25 6 7.75l3.5-3.5"/></svg>'
    : '<svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.25 2.5 7.75 6l-3.5 3.5"/></svg>'
}

/**
 * Resolves live per-child busy states for a sidebar group by querying OpenCode's server data.
 * Works around OpenCode's `ProjectSessionRow` bug where `useSessionTabAvatarState` passes `root = true`,
 * causing finished subagents to show an animating spinner whenever their parent or a sibling is running.
 */
function lookupGroupBusyStates(
  ctx: SetupContext<typeof definition>,
  group: SidebarSubagentGroup,
): Array<boolean | undefined> | undefined {
  const domChildren: ChildRowMatch[] = group.children.map((el) => ({
    label: readRowTitle(el),
    depth: parseChildDepth(el),
  }))

  if (group.kind === "tab") {
    const parsed = parseTabKey(group.key)
    if (!parsed) return undefined
    const server = ctx.servers.get(parsed.serverId)
    if (!server) return undefined
    return resolveChildBusyStates(server.data.session, parsed.sessionId, domChildren)
  }

  // Recent parent row: match an unambiguous root session across connected servers.
  const candidates: Array<{ data: SessionData; parentID: string }> = []
  for (const serverId of ctx.servers.list()) {
    const server = ctx.servers.get(serverId)
    if (!server) continue
    const data = server.data.session
    for (const info of data.list()) {
      if (info.parentID || info.time.archived !== undefined) continue
      if (displayLabel(info) === group.parentTitle) {
        candidates.push({ data, parentID: info.id })
      }
    }
  }
  if (candidates.length !== 1) return undefined
  return resolveChildBusyStates(candidates[0]!.data, candidates[0]!.parentID, domChildren)
}

/**
 * Enhances OpenCode's native left sidebar (Customize → Show → Subagents) by making every
 * parent session with nested subagents collapsible in place and suppressing false family-wide
 * spinners on completed subagents, without moving or replacing OpenCode's SolidJS-managed DOM nodes.
 */
export function installLeftSidebarCollapse(ctx: SetupContext<typeof definition>): void {
  if (typeof document === "undefined" || !document.body) return

  let forceCollapsed = new Set<string>()
  let applying = false
  let scheduled = false
  let rafId: number | undefined

  const getExpandedList = (): readonly string[] => ctx.stores.sidebar.value.expanded

  const setExpandedList = (next: string[]) => {
    ctx.stores.sidebar.set({ expanded: next })
  }

  const handleToggle = (key: string, currentlyExpanded: boolean, hasActiveChild: boolean) => {
    const res = toggleGroupState(key, currentlyExpanded, hasActiveChild, getExpandedList(), forceCollapsed)
    forceCollapsed = res.forceCollapsed
    setExpandedList(res.expanded)
    sync()
  }

  const ensureToggleEl = (group: SidebarSubagentGroup, expanded: boolean, hasRunning: boolean): HTMLElement => {
    let toggle = group.headerEl.querySelector<HTMLElement>(`[${TOGGLE_ATTR}]`)
    const wantTag = group.kind === "tab" ? "BUTTON" : "SPAN"
    if (toggle && (toggle.parentElement !== group.headerEl || toggle.tagName !== wantTag)) {
      toggle.remove()
      toggle = null
    }
    if (!toggle) {
      toggle = document.createElement(wantTag === "BUTTON" ? "button" : "span")
      if (wantTag === "BUTTON") {
        ;(toggle as HTMLButtonElement).type = "button"
      } else {
        toggle.setAttribute("role", "button")
        toggle.tabIndex = 0
      }
      toggle.setAttribute(TOGGLE_ATTR, group.kind)
      // Prevent OpenCode's vertical tab drag handler from starting a drag on this button.
      toggle.setAttribute("data-group-menu-trigger", "")
      toggle.className = "cs-toggle"

      const stop = (event: Event) => {
        event.preventDefault()
        event.stopPropagation()
      }
      toggle.addEventListener("pointerdown", stop)
      toggle.addEventListener("mousedown", stop)
      toggle.addEventListener("click", (event) => {
        event.preventDefault()
        event.stopPropagation()
        const k = toggle!.getAttribute(KEY_ATTR)
        if (!k) return
        const isExp = toggle!.getAttribute("aria-expanded") === "true"
        const activeChild = toggle!.getAttribute("data-cs-active-child") === "true"
        handleToggle(k, isExp, activeChild)
      })
      toggle.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return
        event.preventDefault()
        event.stopPropagation()
        const k = toggle!.getAttribute(KEY_ATTR)
        if (!k) return
        const isExp = toggle!.getAttribute("aria-expanded") === "true"
        const activeChild = toggle!.getAttribute("data-cs-active-child") === "true"
        handleToggle(k, isExp, activeChild)
      })
    }

    const count = String(group.children.length)
    const expStr = expanded ? "true" : "false"
    const runStr = hasRunning ? "true" : "false"
    const activeStr = group.hasActiveChild ? "true" : "false"
    const hasLabel = group.kind === "tab" && group.headerEl.querySelector('[data-slot="tab-label"]') !== null
    const labelStr = hasLabel ? "true" : "false"

    if (toggle.getAttribute(KEY_ATTR) !== group.key) toggle.setAttribute(KEY_ATTR, group.key)
    if (toggle.getAttribute("data-cs-active-child") !== activeStr) {
      toggle.setAttribute("data-cs-active-child", activeStr)
    }
    if (toggle.getAttribute("data-cs-running") !== runStr) toggle.setAttribute("data-cs-running", runStr)
    if (toggle.getAttribute("data-cs-has-label") !== labelStr) toggle.setAttribute("data-cs-has-label", labelStr)

    if (
      toggle.getAttribute("aria-expanded") !== expStr ||
      toggle.getAttribute("data-cs-count") !== count
    ) {
      toggle.setAttribute("aria-expanded", expStr)
      toggle.setAttribute("data-cs-count", count)
      const label = ctx.t("toggle.label")
      toggle.setAttribute("aria-label", `${label} (${count})`)
      toggle.title = `${label} (${count})`
      toggle.innerHTML = `${chevronSvg(expanded)}<span class="cs-toggle-count">${count}</span>`
    }

    if (toggle.parentElement !== group.headerEl) {
      if (group.insertBeforeEl && group.insertBeforeEl.parentElement === group.headerEl) {
        group.headerEl.insertBefore(toggle, group.insertBeforeEl)
      } else {
        group.headerEl.appendChild(toggle)
      }
    }

    return toggle
  }

  const sync = () => {
    if (applying) return
    applying = true
    try {
      const expandedSet = new Set(getExpandedList())
      const groups = collectSidebarGroups(document)
      const activeHeaders = new Set<HTMLElement>()
      const activeHidden = new Set<HTMLElement>()
      const activeStale = new Set<HTMLElement>()

      if (forceCollapsed.size > 0) {
        const activeChildKeys = new Set(groups.filter((g) => g.hasActiveChild).map((g) => g.key))
        for (const k of Array.from(forceCollapsed)) {
          if (!activeChildKeys.has(k)) forceCollapsed.delete(k)
        }
      }

      for (const group of groups) {
        activeHeaders.add(group.headerEl)
        const busyStates = lookupGroupBusyStates(ctx, group)
        let hasRunning = false

        for (let i = 0; i < group.children.length; i++) {
          const child = group.children[i]!
          const realBusy = busyStates?.[i]
          if (realBusy === false) {
            activeStale.add(child)
            if (child.getAttribute(STALE_SPINNER_ATTR) !== "true") {
              child.setAttribute(STALE_SPINNER_ATTR, "true")
            }
          } else {
            if (child.hasAttribute(STALE_SPINNER_ATTR)) child.removeAttribute(STALE_SPINNER_ATTR)
            if (realBusy === true || (realBusy === undefined && isRowRunningDom(child))) {
              hasRunning = true
            }
          }
        }

        const expanded = isGroupExpanded(group.key, group.hasActiveChild, expandedSet, forceCollapsed)
        ensureToggleEl(group, expanded, hasRunning)

        for (const child of group.children) {
          if (expanded) {
            if (child.hasAttribute(HIDDEN_ATTR)) child.removeAttribute(HIDDEN_ATTR)
          } else {
            activeHidden.add(child)
            if (child.getAttribute(HIDDEN_ATTR) !== "true") child.setAttribute(HIDDEN_ATTR, "true")
          }
        }
      }

      for (const staleToggle of document.querySelectorAll<HTMLElement>(`[${TOGGLE_ATTR}]`)) {
        const parent = staleToggle.parentElement
        if (!parent || !activeHeaders.has(parent)) staleToggle.remove()
      }

      for (const staleHidden of document.querySelectorAll<HTMLElement>(`[${HIDDEN_ATTR}]`)) {
        if (!activeHidden.has(staleHidden)) staleHidden.removeAttribute(HIDDEN_ATTR)
      }

      for (const staleSpin of document.querySelectorAll<HTMLElement>(`[${STALE_SPINNER_ATTR}]`)) {
        if (!activeStale.has(staleSpin)) staleSpin.removeAttribute(STALE_SPINNER_ATTR)
      }
    } finally {
      applying = false
    }
  }

  const scheduleSync = () => {
    if (applying || scheduled) return
    scheduled = true
    const run = () => {
      scheduled = false
      rafId = undefined
      sync()
    }
    if (typeof requestAnimationFrame === "function") {
      rafId = requestAnimationFrame(run)
    } else {
      queueMicrotask(run)
    }
  }

  createEffect(() => {
    ctx.stores.sidebar.value.expanded
    scheduleSync()
  })

  // React immediately when any subagent starts or finishes, even if a running sibling/parent keeps
  // OpenCode's DOM unchanged.
  createEffect(() => {
    for (const serverId of ctx.servers.list()) {
      const server = ctx.servers.get(serverId)
      if (!server) continue
      const data = server.data.session
      data.active()
      for (const info of data.list()) {
        if (info.parentID && info.time.archived === undefined) {
          data.status(info.id)
          data.pending.list(info.id)
        }
      }
    }
    scheduleSync()
  })

  const observer = new MutationObserver((records) => {
    if (applying) return
    for (const record of records) {
      const target = record.target instanceof Element ? record.target : record.target.parentElement
      if (!target) continue
      if (target.closest(`[${TOGGLE_ATTR}]`)) continue
      if (
        target.closest('[data-slot="vertical-tabs"]') ||
        target.querySelector?.('[data-slot="vertical-tabs"]')
      ) {
        scheduleSync()
        return
      }
    }
  })

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["aria-current", "data-state", "style", "data-tab-key", "data-orientation"],
  })

  scheduleSync()

  onCleanup(() => {
    observer.disconnect()
    if (rafId !== undefined && typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId)
    for (const el of document.querySelectorAll(`[${TOGGLE_ATTR}]`)) el.remove()
    for (const el of document.querySelectorAll(`[${HIDDEN_ATTR}]`)) el.removeAttribute(HIDDEN_ATTR)
    for (const el of document.querySelectorAll(`[${STALE_SPINNER_ATTR}]`)) el.removeAttribute(STALE_SPINNER_ATTR)
  })
}
