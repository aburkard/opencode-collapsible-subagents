import { Schema } from "effect";
import { Plugin, Store } from "@opencode/plugin/gui";

const en = {
  "toggle.label": "Expand or collapse subagents",
};

export const definition = Plugin.define({
  i18n: { en },
  stores: {
    sidebar: Store.global(
      Schema.Struct({
        expanded: Schema.Array(Schema.String),
      }),
      { expanded: [] },
      "plugin.subagent-dashboard.leftSidebar",
    ),
  },
});
