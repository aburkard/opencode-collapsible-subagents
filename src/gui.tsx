import { Plugin, Style } from "@opencode/plugin/gui";
import { definition } from "./gui/definition.js";
import { sidebarCss } from "./gui/css.js";
import { installLeftSidebarCollapse } from "./gui/collapse.js";

export default Plugin.define({
  ...definition,
  setup(ctx) {
    ctx.add(Style, sidebarCss);
    installLeftSidebarCollapse(ctx);
  },
});
