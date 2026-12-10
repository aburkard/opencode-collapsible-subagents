import { describe, expect, it } from "vitest";
import {
  collectSidebarGroups,
  isGroupExpanded,
  toggleGroupState,
} from "../src/gui/collapse.js";

/** Minimal DOM node double matching OpenCode's Customize sidebar structure for collectSidebarGroups. */
class FakeEl {
  children: FakeEl[] = [];
  parentElement: FakeEl | null = null;
  attrs = new Map<string, string>();
  style: { paddingInlineStart?: string } = {};
  textContent = "";

  constructor(
    public tagName: string,
    attrs: Record<string, string> = {},
    style: { paddingInlineStart?: string } = {},
  ) {
    for (const [k, v] of Object.entries(attrs)) this.attrs.set(k, v);
    this.style = style;
  }

  append(...nodes: FakeEl[]) {
    for (const n of nodes) {
      n.parentElement = this;
      this.children.push(n);
    }
    return this;
  }

  get previousElementSibling(): FakeEl | null {
    if (!this.parentElement) return null;
    const i = this.parentElement.children.indexOf(this);
    return i > 0 ? this.parentElement.children[i - 1]! : null;
  }

  get lastElementChild(): FakeEl | null {
    return this.children.length > 0
      ? this.children[this.children.length - 1]!
      : null;
  }

  hasAttribute(name: string) {
    return this.attrs.has(name);
  }

  getAttribute(name: string) {
    return this.attrs.get(name) ?? null;
  }

  contains(other: FakeEl): boolean {
    if (other === this) return true;
    return this.children.some((c) => c.contains(other));
  }

  matches(selector: string): boolean {
    if (selector === '[data-slot="vertical-tabs"]')
      return this.attrs.get("data-slot") === "vertical-tabs";
    if (selector === '[data-titlebar-tab-slot][data-orientation="vertical"]') {
      return (
        this.attrs.has("data-titlebar-tab-slot") &&
        this.attrs.get("data-orientation") === "vertical"
      );
    }
    if (selector === "[data-titlebar-tab-slot]")
      return this.attrs.has("data-titlebar-tab-slot");
    if (selector === "[data-titlebar-tab]")
      return this.attrs.has("data-titlebar-tab");
    if (selector === "[data-titlebar-tab-action]")
      return this.attrs.has("data-titlebar-tab-action");
    if (selector === '[data-slot="tab-label"]')
      return this.attrs.get("data-slot") === "tab-label";
    if (selector === '[data-slot="tab-close"]')
      return this.attrs.get("data-slot") === "tab-close";
    if (selector === '[data-component="activity-ring"]')
      return this.attrs.get("data-component") === "activity-ring";
    return false;
  }

  closest(selector: string): FakeEl | null {
    let cur: FakeEl | null = this;
    while (cur) {
      if (cur.matches(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  querySelectorAll(selector: string): FakeEl[] {
    const out: FakeEl[] = [];
    const walk = (node: FakeEl) => {
      for (const child of node.children) {
        if (child.matches(selector)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }

  querySelector(selector: string): FakeEl | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

describe("collapsible subagents", () => {
  it("defaults to collapsed unless explicitly expanded or a child subagent is active", () => {
    const empty = new Set<string>();
    expect(isGroupExpanded("tab:1", false, empty, empty)).toBe(false);
    expect(isGroupExpanded("tab:1", false, new Set(["tab:1"]), empty)).toBe(
      true,
    );
    expect(isGroupExpanded("tab:1", true, empty, empty)).toBe(true);
    expect(isGroupExpanded("tab:1", true, empty, new Set(["tab:1"]))).toBe(
      false,
    );
  });

  it("expands, collapses, and respects force-collapse while a child subagent is active", () => {
    let res = toggleGroupState("tab:1", false, false, [], new Set());
    expect(res.expanded).toEqual(["tab:1"]);
    expect(res.forceCollapsed.size).toBe(0);

    res = toggleGroupState(
      "tab:1",
      true,
      false,
      res.expanded,
      res.forceCollapsed,
    );
    expect(res.expanded).toEqual([]);
    expect(res.forceCollapsed.size).toBe(0);

    res = toggleGroupState("tab:1", true, true, [], new Set());
    expect(res.expanded).toEqual([]);
    expect(res.forceCollapsed.has("tab:1")).toBe(true);
    expect(
      isGroupExpanded("tab:1", true, new Set(res.expanded), res.forceCollapsed),
    ).toBe(false);

    res = toggleGroupState(
      "tab:1",
      false,
      true,
      res.expanded,
      res.forceCollapsed,
    );
    expect(res.expanded).toEqual(["tab:1"]);
    expect(res.forceCollapsed.has("tab:1")).toBe(false);
    expect(
      isGroupExpanded("tab:1", true, new Set(res.expanded), res.forceCollapsed),
    ).toBe(true);
  });

  it("caps persisted expanded keys to 200 entries (evicts oldest)", () => {
    const existing = Array.from({ length: 200 }, (_, i) => `tab:${i}`);
    const res = toggleGroupState("tab:new", false, false, existing, new Set());
    expect(res.expanded).toHaveLength(200);
    expect(res.expanded[0]).toBe("tab:1");
    expect(res.expanded[199]).toBe("tab:new");
  });

  it("finds open tabs wrapped in session-tab-popover-trigger and recent parent groups", () => {
    const doc = new FakeEl("DIV");
    const sidebar = new FakeEl("DIV", { "data-slot": "vertical-tabs" });
    const list = new FakeEl("DIV", {
      "data-titlebar-tab-list": "",
      "data-orientation": "vertical",
    });

    const tabSlot = new FakeEl("DIV", {
      "data-titlebar-tab-slot": "",
      "data-tab-key": "sidecar\n/server/abc/session/ses_parent",
      "data-orientation": "vertical",
    });
    const popoverTrigger = new FakeEl("DIV", {
      "data-component": "session-tab-popover-trigger",
    });
    const tabHeader = new FakeEl("DIV", { "data-titlebar-tab": "" });
    const tabClose = new FakeEl("DIV", { "data-slot": "tab-close" });
    tabHeader.append(new FakeEl("A", { "data-slot": "tab-link" }), tabClose);
    popoverTrigger.append(tabHeader);

    const sub1 = new FakeEl(
      "BUTTON",
      { "data-titlebar-tab-action": "", title: "Running child" },
      { paddingInlineStart: "calc(2rem + 14px)" },
    );
    sub1.append(new FakeEl("SVG", { "data-component": "activity-ring" }));
    const sub2 = new FakeEl(
      "BUTTON",
      {
        "data-titlebar-tab-action": "",
        title: "Active grandchild",
        "aria-current": "page",
      },
      { paddingInlineStart: "calc(2rem + 28px)" },
    );
    tabSlot.append(popoverTrigger, sub1, sub2);

    const projectHeader = new FakeEl("DIV");
    projectHeader.textContent = "hyperspell";
    const recentParent = new FakeEl("BUTTON", {
      "data-titlebar-tab-action": "",
      title: "Old task",
    });
    const recentStatus = new FakeEl("SPAN");
    recentParent.append(new FakeEl("SPAN"), recentStatus);
    const recentChild = new FakeEl(
      "BUTTON",
      { "data-titlebar-tab-action": "", title: "Old subagent" },
      { paddingInlineStart: "calc(2rem + 14px)" },
    );

    list.append(projectHeader, tabSlot, recentParent, recentChild);
    sidebar.append(list);
    doc.append(sidebar);

    const groups = collectSidebarGroups(doc as unknown as ParentNode);
    expect(groups).toHaveLength(2);

    expect(groups[0]).toMatchObject({
      key: "sidecar\n/server/abc/session/ses_parent",
      kind: "tab",
      headerEl: tabHeader,
      insertBeforeEl: tabClose,
      hasRunning: true,
      hasActiveChild: true,
    });
    expect(groups[0]!.children).toEqual([sub1, sub2]);

    expect(groups[1]).toMatchObject({
      key: "recent:hyperspell\nOld task",
      kind: "recent",
      headerEl: recentParent,
      insertBeforeEl: recentStatus,
      hasRunning: false,
      hasActiveChild: false,
    });
    expect(groups[1]!.children).toEqual([recentChild]);
  });
});
