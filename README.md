# opencode-collapsible-subagents

Tiny OpenCode Desktop GUI plugin that adds per-session collapse/expand pills (`▸ N` / `▾ N`) to native subagents in the left sidebar.

## What it does

When OpenCode's vertical **Customize** sidebar has **Show → Subagents** enabled, every loaded subagent renders expanded under its parent session. This plugin makes each parent collapsible in place without replacing OpenCode's native sidebar UI:

- Adds a compact `[▸ N]` / `[▾ N]` toggle pill to any open tab or recent session that has subagents underneath it.
- Starts collapsed by default so chats with many subagents stay one line; auto-expands when a subagent inside is selected.
- Highlights the pill in accent blue while any hidden subagent inside is running.
- Persists your expanded parents across reloads.

## Prerequisites

In OpenCode Desktop:
1. **Settings → Experimental → Organize vertical sidebar → Customize**
2. Click the sliders icon (**View options**) in the left sidebar → **Show → Subagents**

## Install

Clone anywhere and symlink into `~/.config/opencode/plugins/` (prebuilt `dist/gui-experimental.cjs` is included):

```bash
git clone https://github.com/aburkard/opencode-collapsible-subagents ~/src/opencode-collapsible-subagents
ln -s ~/src/opencode-collapsible-subagents ~/.config/opencode/plugins/opencode-collapsible-subagents
```

Then reload OpenCode Desktop (`Cmd+R`).

## Development

```bash
npm install
npm run check   # typecheck + vitest + vite build
```
