import { createEffect, onCleanup } from "solid-js";
import type { SetupContext } from "@opencode/plugin/gui";
import type { definition } from "./definition.js";

const MAX_PERSISTED_EXPANDED = 200;
const TOGGLE_ATTR = "data-cs-toggle";
const HIDDEN_ATTR = "data-cs-sub-hidden";
const KEY_ATTR = "data-cs-key";

export type SidebarSubagentGroup = {
  readonly key: string;
  readonly kind: "tab" | "recent";
  readonly headerEl: HTMLElement;
  readonly insertBeforeEl: Element | null;
  readonly children: readonly HTMLElement[];
  readonly hasRunning: boolean;
  readonly hasActiveChild: boolean;
};

/** Pure helper: whether a collapsible parent group should currently be expanded. */
export function isGroupExpanded(
  key: string,
  hasActiveChild: boolean,
  expanded: ReadonlySet<string>,
  forceCollapsed: ReadonlySet<string>,
): boolean {
  if (expanded.has(key)) return true;
  if (hasActiveChild && !forceCollapsed.has(key)) return true;
  return false;
}

/** Pure helper: computes the next persisted expanded list & force-collapsed override on toggle click. */
export function toggleGroupState(
  key: string,
  currentlyExpanded: boolean,
  hasActiveChild: boolean,
  expandedList: readonly string[],
  forceCollapsed: ReadonlySet<string>,
): { readonly expanded: string[]; readonly forceCollapsed: Set<string> } {
  const nextForce = new Set(forceCollapsed);
  if (currentlyExpanded) {
    if (hasActiveChild) nextForce.add(key);
    else nextForce.delete(key);
    return {
      expanded: expandedList.filter((item) => item !== key),
      forceCollapsed: nextForce,
    };
  }
  nextForce.delete(key);
  const deduped = expandedList.filter((item) => item !== key);
  deduped.push(key);
  if (deduped.length > MAX_PERSISTED_EXPANDED) {
    deduped.splice(0, deduped.length - MAX_PERSISTED_EXPANDED);
  }
  return { expanded: deduped, forceCollapsed: nextForce };
}

function hasChildIndent(el: HTMLElement): boolean {
  const inline = el.style?.paddingInlineStart;
  if (inline && inline.trim().length > 0) return true;
  const rawStyle = el.getAttribute("style");
  return Boolean(rawStyle && /padding-inline-start\s*:/i.test(rawStyle));
}

function isRowRunning(el: Element): boolean {
  return el.querySelector('[data-component="activity-ring"]') !== null;
}

function isRowActive(el: Element): boolean {
  return (
    el.getAttribute("aria-current") === "page" ||
    el.getAttribute("data-state") === "pressed"
  );
}

function recentParentKey(el: HTMLElement, container: Element): string {
  const title =
    el.getAttribute("title")?.trim() ||
    el.querySelector(".truncate")?.textContent?.trim() ||
    "";
  // Scope to preceding group header if present so identical titles in different projects don't collide.
  let cursor: Element | null = el.previousElementSibling;
  while (cursor && cursor.parentElement === container) {
    if (
      !cursor.hasAttribute("data-titlebar-tab-action") &&
      !cursor.hasAttribute("data-titlebar-tab-slot")
    ) {
      const heading = cursor.textContent?.trim();
      if (heading) return `recent:${heading}\n${title}`;
    }
    cursor = cursor.previousElementSibling;
  }
  return `recent:${title}`;
}

/**
 * Scans OpenCode's vertical Customize sidebar DOM for parent rows that have native subagent rows
 * rendered beneath them (both open tabs via `tabFooter` and recent sessions via `GroupFooter`).
 */
export function collectSidebarGroups(root: ParentNode): SidebarSubagentGroup[] {
  const groups: SidebarSubagentGroup[] = [];
  const sidebars = root.querySelectorAll('[data-slot="vertical-tabs"]');

  for (const sidebar of sidebars) {
    // 1. Open tabs (`SessionTabSlot` -> `HoverCard.Trigger` -> `TabNavItem[data-titlebar-tab]`,
    //    plus `<button data-titlebar-tab-action>` subagent rows rendered by `tabFooter` inside the slot).
    const slots = sidebar.querySelectorAll<HTMLElement>(
      '[data-titlebar-tab-slot][data-orientation="vertical"]',
    );
    for (const slot of slots) {
      const tabKey = slot.getAttribute("data-tab-key");
      if (!tabKey) continue;
      // TabNavItem is wrapped in `div[data-component="session-tab-popover-trigger"]`, not a direct child.
      const headerEl = slot.querySelector<HTMLElement>("[data-titlebar-tab]");
      if (!headerEl) continue;

      const children = Array.from(
        slot.querySelectorAll<HTMLElement>("[data-titlebar-tab-action]"),
      ).filter((child) => !headerEl.contains(child));
      if (children.length === 0) continue;

      const labelEl = headerEl.querySelector('[data-slot="tab-label"]');
      const closeEl = headerEl.querySelector('[data-slot="tab-close"]');
      groups.push({
        key: tabKey,
        kind: "tab",
        headerEl,
        insertBeforeEl: labelEl ?? closeEl,
        children,
        hasRunning: children.some(isRowRunning),
        hasActiveChild: children.some(isRowActive),
      });
    }

    // 2. Closed/recent parent sessions (outside `[data-titlebar-tab-slot]`, in `[data-titlebar-tab-list]` or `[data-tab-group]`).
    const containers = new Set<Element>();
    for (const action of sidebar.querySelectorAll(
      "[data-titlebar-tab-action]",
    )) {
      if (action.closest("[data-titlebar-tab-slot]")) continue;
      if (action.parentElement) containers.add(action.parentElement);
    }

    for (const container of containers) {
      const direct = Array.from(container.children);
      for (let i = 0; i < direct.length; i++) {
        const el = direct[i] as HTMLElement | undefined;
        if (!el || !el.hasAttribute("data-titlebar-tab-action")) continue;
        if (hasChildIndent(el)) continue;

        const children: HTMLElement[] = [];
        let j = i + 1;
        while (j < direct.length) {
          const next = direct[j] as HTMLElement | undefined;
          if (!next || !next.hasAttribute("data-titlebar-tab-action")) break;
          if (!hasChildIndent(next)) break;
          children.push(next);
          j++;
        }
        if (children.length === 0) continue;

        // Trailing status container is the last child <span> of ProjectSessionRow.
        const insertBeforeEl = el.lastElementChild;
        groups.push({
          key: recentParentKey(el, container),
          kind: "recent",
          headerEl: el,
          insertBeforeEl,
          children,
          hasRunning: children.some(isRowRunning),
          hasActiveChild: children.some(isRowActive),
        });
        i = j - 1;
      }
    }
  }

  return groups;
}

function chevronSvg(expanded: boolean): string {
  return expanded
    ? '<svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.25 6 7.75l3.5-3.5"/></svg>'
    : '<svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.25 2.5 7.75 6l-3.5 3.5"/></svg>';
}

/**
 * Enhances OpenCode's native left sidebar (Customize → Show → Subagents) by making every
 * parent session with nested subagents collapsible in place, without moving or replacing
 * OpenCode's SolidJS-managed DOM nodes.
 */
export function installLeftSidebarCollapse(
  ctx: SetupContext<typeof definition>,
): void {
  if (typeof document === "undefined" || !document.body) return;

  let forceCollapsed = new Set<string>();
  let applying = false;
  let scheduled = false;
  let rafId: number | undefined;

  const getExpandedList = (): readonly string[] =>
    ctx.stores.sidebar.value.expanded;

  const setExpandedList = (next: string[]) => {
    ctx.stores.sidebar.set({ expanded: next });
  };

  const handleToggle = (
    key: string,
    currentlyExpanded: boolean,
    hasActiveChild: boolean,
  ) => {
    const res = toggleGroupState(
      key,
      currentlyExpanded,
      hasActiveChild,
      getExpandedList(),
      forceCollapsed,
    );
    forceCollapsed = res.forceCollapsed;
    setExpandedList(res.expanded);
    sync();
  };

  const ensureToggleEl = (
    group: SidebarSubagentGroup,
    expanded: boolean,
  ): HTMLElement => {
    let toggle = group.headerEl.querySelector<HTMLElement>(`[${TOGGLE_ATTR}]`);
    const wantTag = group.kind === "tab" ? "BUTTON" : "SPAN";
    if (
      toggle &&
      (toggle.parentElement !== group.headerEl || toggle.tagName !== wantTag)
    ) {
      toggle.remove();
      toggle = null;
    }
    if (!toggle) {
      toggle = document.createElement(wantTag === "BUTTON" ? "button" : "span");
      if (wantTag === "BUTTON") {
        (toggle as HTMLButtonElement).type = "button";
      } else {
        toggle.setAttribute("role", "button");
        toggle.tabIndex = 0;
      }
      toggle.setAttribute(TOGGLE_ATTR, group.kind);
      // Prevent OpenCode's vertical tab drag handler from starting a drag on this button.
      toggle.setAttribute("data-group-menu-trigger", "");
      toggle.className = "cs-toggle";

      const stop = (event: Event) => {
        event.preventDefault();
        event.stopPropagation();
      };
      toggle.addEventListener("pointerdown", stop);
      toggle.addEventListener("mousedown", stop);
      toggle.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const k = toggle!.getAttribute(KEY_ATTR);
        if (!k) return;
        const isExp = toggle!.getAttribute("aria-expanded") === "true";
        const activeChild =
          toggle!.getAttribute("data-cs-active-child") === "true";
        handleToggle(k, isExp, activeChild);
      });
      toggle.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        event.stopPropagation();
        const k = toggle!.getAttribute(KEY_ATTR);
        if (!k) return;
        const isExp = toggle!.getAttribute("aria-expanded") === "true";
        const activeChild =
          toggle!.getAttribute("data-cs-active-child") === "true";
        handleToggle(k, isExp, activeChild);
      });
    }

    const count = String(group.children.length);
    const expStr = expanded ? "true" : "false";
    const runStr = group.hasRunning ? "true" : "false";
    const activeStr = group.hasActiveChild ? "true" : "false";
    const hasLabel =
      group.kind === "tab" &&
      group.headerEl.querySelector('[data-slot="tab-label"]') !== null;
    const labelStr = hasLabel ? "true" : "false";

    if (toggle.getAttribute(KEY_ATTR) !== group.key)
      toggle.setAttribute(KEY_ATTR, group.key);
    if (toggle.getAttribute("data-cs-active-child") !== activeStr) {
      toggle.setAttribute("data-cs-active-child", activeStr);
    }
    if (toggle.getAttribute("data-cs-running") !== runStr)
      toggle.setAttribute("data-cs-running", runStr);
    if (toggle.getAttribute("data-cs-has-label") !== labelStr)
      toggle.setAttribute("data-cs-has-label", labelStr);

    if (
      toggle.getAttribute("aria-expanded") !== expStr ||
      toggle.getAttribute("data-cs-count") !== count
    ) {
      toggle.setAttribute("aria-expanded", expStr);
      toggle.setAttribute("data-cs-count", count);
      const label = ctx.t("toggle.label");
      toggle.setAttribute("aria-label", `${label} (${count})`);
      toggle.title = `${label} (${count})`;
      toggle.innerHTML = `${chevronSvg(expanded)}<span class="cs-toggle-count">${count}</span>`;
    }

    if (toggle.parentElement !== group.headerEl) {
      if (
        group.insertBeforeEl &&
        group.insertBeforeEl.parentElement === group.headerEl
      ) {
        group.headerEl.insertBefore(toggle, group.insertBeforeEl);
      } else {
        group.headerEl.appendChild(toggle);
      }
    }

    return toggle;
  };

  const sync = () => {
    if (applying) return;
    applying = true;
    try {
      const expandedSet = new Set(getExpandedList());
      const groups = collectSidebarGroups(document);
      const activeHeaders = new Set<HTMLElement>();
      const activeHidden = new Set<HTMLElement>();

      if (forceCollapsed.size > 0) {
        const activeChildKeys = new Set(
          groups.filter((g) => g.hasActiveChild).map((g) => g.key),
        );
        for (const k of Array.from(forceCollapsed)) {
          if (!activeChildKeys.has(k)) forceCollapsed.delete(k);
        }
      }

      for (const group of groups) {
        activeHeaders.add(group.headerEl);
        const expanded = isGroupExpanded(
          group.key,
          group.hasActiveChild,
          expandedSet,
          forceCollapsed,
        );
        ensureToggleEl(group, expanded);

        for (const child of group.children) {
          if (expanded) {
            if (child.hasAttribute(HIDDEN_ATTR))
              child.removeAttribute(HIDDEN_ATTR);
          } else {
            activeHidden.add(child);
            if (child.getAttribute(HIDDEN_ATTR) !== "true")
              child.setAttribute(HIDDEN_ATTR, "true");
          }
        }
      }

      for (const staleToggle of document.querySelectorAll<HTMLElement>(
        `[${TOGGLE_ATTR}]`,
      )) {
        const parent = staleToggle.parentElement;
        if (!parent || !activeHeaders.has(parent)) staleToggle.remove();
      }

      for (const staleHidden of document.querySelectorAll<HTMLElement>(
        `[${HIDDEN_ATTR}]`,
      )) {
        if (!activeHidden.has(staleHidden))
          staleHidden.removeAttribute(HIDDEN_ATTR);
      }
    } finally {
      applying = false;
    }
  };

  const scheduleSync = () => {
    if (applying || scheduled) return;
    scheduled = true;
    const run = () => {
      scheduled = false;
      rafId = undefined;
      sync();
    };
    if (typeof requestAnimationFrame === "function") {
      rafId = requestAnimationFrame(run);
    } else {
      queueMicrotask(run);
    }
  };

  createEffect(() => {
    ctx.stores.sidebar.value.expanded;
    scheduleSync();
  });

  const observer = new MutationObserver((records) => {
    if (applying) return;
    for (const record of records) {
      const target =
        record.target instanceof Element
          ? record.target
          : record.target.parentElement;
      if (!target) continue;
      if (target.closest(`[${TOGGLE_ATTR}]`)) continue;
      if (
        target.closest('[data-slot="vertical-tabs"]') ||
        target.querySelector?.('[data-slot="vertical-tabs"]')
      ) {
        scheduleSync();
        return;
      }
    }
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [
      "aria-current",
      "data-state",
      "style",
      "data-tab-key",
      "data-orientation",
    ],
  });

  scheduleSync();

  onCleanup(() => {
    observer.disconnect();
    if (rafId !== undefined && typeof cancelAnimationFrame === "function")
      cancelAnimationFrame(rafId);
    for (const el of document.querySelectorAll(`[${TOGGLE_ATTR}]`)) el.remove();
    for (const el of document.querySelectorAll(`[${HIDDEN_ATTR}]`))
      el.removeAttribute(HIDDEN_ATTR);
  });
}
