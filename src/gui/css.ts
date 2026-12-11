export const sidebarCss = `
[data-cs-sub-hidden="true"] { display: none !important; }
[data-cs-stale-spinner="true"] [data-component="activity-ring"] { display: none !important; }
.cs-toggle { all: unset; box-sizing: border-box; flex: none; display: inline-flex; align-items: center; gap: 2px; height: 18px; padding: 0 5px 0 3px; border-radius: 999px; font-size: 10.5px; font-weight: 500; font-variant-numeric: tabular-nums; line-height: 1; cursor: pointer; color: var(--v2-text-text-faint, rgba(127,127,127,.85)); background: var(--v2-background-bg-muted, rgba(127,127,127,.14)); transition: background .1s ease, color .1s ease; }
.cs-toggle[data-cs-toggle="tab"] { margin-inline-end: 22px; }
.cs-toggle[data-cs-toggle="tab"][data-cs-has-label="true"] { margin-inline-end: 2px; }
[data-titlebar-tab][data-editing="true"] > .cs-toggle { display: none; }
.cs-toggle:hover { background: var(--v2-background-bg-muted, rgba(127,127,127,.24)); color: var(--v2-text-text-base, inherit); }
.cs-toggle:focus-visible { outline: 1px solid var(--v2-blue-600, #3b82f6); outline-offset: 1px; }
.cs-toggle[data-cs-running="true"] { color: var(--v2-blue-600, #3b82f6); background: rgba(59,130,246,.16); }
.cs-toggle[data-cs-running="true"]:hover { background: rgba(59,130,246,.24); }
:is([data-titlebar-tab][data-active="true"], [data-titlebar-tab-slot][data-active="true"] [data-titlebar-tab]) > .cs-toggle { background: color-mix(in srgb, currentColor 14%, transparent); color: inherit; }
:is([data-titlebar-tab][data-active="true"], [data-titlebar-tab-slot][data-active="true"] [data-titlebar-tab]) > .cs-toggle:hover { background: color-mix(in srgb, currentColor 22%, transparent); }
:is([data-titlebar-tab][data-active="true"], [data-titlebar-tab-slot][data-active="true"] [data-titlebar-tab]) > .cs-toggle[data-cs-running="true"] { color: var(--v2-blue-600, #3b82f6); background: rgba(59,130,246,.18); }
:root[data-retro-skin] :is([data-titlebar-tab][data-active="true"], [data-titlebar-tab-slot][data-active="true"] [data-titlebar-tab]) > .cs-toggle[data-cs-running="true"] { color: inherit; background: rgba(255,255,255,.22); }
.cs-toggle svg { flex: none; opacity: .85; }
.cs-toggle-count { line-height: 1; }
`;
