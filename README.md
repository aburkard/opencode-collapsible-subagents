# opencode-collapsible-subagents

Adds collapse/expand caret pills to parent sessions in [OpenCode Desktop](https://opencode.ai/)'s left sidebar.

![Before and after comparison showing OpenCode's Customize sidebar with subagents expanded vs. folded behind caret pills](assets/before-after.png)

OpenCode's **Customize** sidebar can already show subagents under their parent session, but it renders all of them expanded all the time. If you have a few active chats spawning subagents, the sidebar fills up fast.

This plugin leaves OpenCode's native sidebar rows alone and puts a small `▸ N` / `▾ N` pill on any open tab or recent session that has subagents under it. Sessions start folded to one line, expand when you click the pill (or when you click into one of their subagents), turn blue while a hidden subagent is still running, and remember what you left open across reloads. It also hides the stray running spinner OpenCode sometimes leaves on finished subagents while their parent or a sibling is still active.

![Light mode sidebar showing an auto-expanded active subagent, a blue pill for running background subagents, and hover close alignment](assets/light-mode.png)

## Setup

First, turn on OpenCode's built-in subagent nesting:

1. Open **Settings → Experimental → Organize vertical sidebar** and pick **Customize**.
2. Click the sliders icon (**View options**) in the left sidebar → **Show → Subagents**.

Then clone this repo into your OpenCode plugins folder. The built `dist/gui-experimental.cjs` bundle is checked in, so you don't need Node or a build step:

```bash
git clone https://github.com/aburkard/opencode-collapsible-subagents ~/.config/opencode/plugins/opencode-collapsible-subagents
```

Reload OpenCode Desktop (`Cmd+R`) once if it's already open.

If you'd rather keep the repo elsewhere, symlink it into `~/.config/opencode/plugins/`:

```bash
git clone https://github.com/aburkard/opencode-collapsible-subagents ~/src/opencode-collapsible-subagents
ln -s ~/src/opencode-collapsible-subagents ~/.config/opencode/plugins/opencode-collapsible-subagents
```

To update later, pull and reload:

```bash
git -C ~/.config/opencode/plugins/opencode-collapsible-subagents pull
```

## Development

Requires Node.js 20+.

```bash
npm install
npm run check   # typecheck, vitest, and vite build
```

When installed or symlinked in `~/.config/opencode/plugins/`, `npm run build` (or `npm run watch`) hot-reloads straight into OpenCode Desktop.

## Notes

- Targets OpenCode Desktop V2 (`2.4.x` / `2.5.x`).
- Uses OpenCode's experimental GUI plugin API (`./gui-experimental`) and hooks into the left sidebar's DOM attributes (`data-titlebar-tab-slot`, `data-titlebar-tab`, `data-titlebar-tab-action`), so a future OpenCode sidebar overhaul may need a selector update—or make this plugin unnecessary.
- MIT License.
