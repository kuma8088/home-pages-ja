// Modified by kuma8088 on 2026-12-24: Japanese localization.
import { Setting, setIcon } from "obsidian";
import { formatRelativeTime } from "../utils/date";
import { isExcluded, isInScope } from "../utils/vault";
import { addNumberSetting, addPathSetting, addTextareaSetting } from "../ui/settingHelpers";
import { WidgetDefinition, clampInt, normalizeWith, toStringList } from "./types";

export interface RecentConfig extends Record<string, unknown> {
  limit: number;
  folder: string;
  excludeFolders: string[];
  sortBy: "mtime" | "ctime";
  showFolder: boolean;
}

const DEFAULTS: RecentConfig = { limit: 8, folder: "", excludeFolders: [], sortBy: "mtime", showFolder: false };

export const recentWidget: WidgetDefinition<RecentConfig> = {
  kind: "recent",
  name: "最近のノート",
  description: "最近更新または作成したノートを一覧で表示します。クリックすると開きます。",
  icon: "history",
  accent: "#2563eb",
  defaultSize: { w: 4, h: 6 },
  defaultConfig: () => ({ ...DEFAULTS, excludeFolders: [] }),
  normalizeConfig: (raw) => {
    const config = normalizeWith(DEFAULTS, raw);
    config.limit = clampInt(config.limit, 1, 50, DEFAULTS.limit);
    config.excludeFolders = toStringList(config.excludeFolders);
    config.sortBy = config.sortBy === "ctime" ? "ctime" : "mtime";
    return config;
  },

  render(body, ctx) {
    const { app, config } = ctx;
    const all = app.vault.getMarkdownFiles();
    const files = all
      .filter((file) => isInScope(file, config.folder) && !isExcluded(file, config.excludeFolders))
      .sort((a, b) => (config.sortBy === "ctime" ? b.stat.ctime - a.stat.ctime : b.stat.mtime - a.stat.mtime))
      .slice(0, config.limit);
    ctx.setSubtitle(config.folder.trim() ? `${config.folder.trim()} · ${files.length}件` : `保管庫全体 · ${all.length}件`);

    const list = body.createDiv({ cls: "hp-list" });
    if (files.length === 0) {
      list.createDiv({ cls: "hp-empty", text: "ノートはまだありません" });
      return;
    }
    for (const file of files) {
      const row = list.createDiv({ cls: "hp-list-row is-clickable", attr: { title: file.path } });
      setIcon(row.createSpan({ cls: "hp-list-icon" }), "file-text");
      const text = row.createDiv({ cls: "hp-list-text" });
      text.createDiv({ cls: "hp-list-title", text: file.basename });
      if (config.showFolder && file.parent && file.parent.path !== "/") {
        text.createDiv({ cls: "hp-list-sub", text: file.parent.path });
      }
      row.createSpan({ cls: "hp-list-meta", text: formatRelativeTime(config.sortBy === "ctime" ? file.stat.ctime : file.stat.mtime) });
      row.addEventListener("click", (event) => void ctx.openPath(file.path, { event }));
    }
  },

  renderSettings(container, ctx) {
    const { config } = ctx;
    addNumberSetting(container, { name: "表示件数", value: config.limit, min: 1, max: 50, onChange: (value) => ctx.update({ limit: value }) });
    addPathSetting(container, ctx.app, {
      name: "対象フォルダ",
      desc: "指定したフォルダ内のノートだけを表示します。空欄にすると保管庫全体が対象になります。",
      value: config.folder,
      suggest: { files: false, folders: true },
      onChange: (value) => ctx.update({ folder: value })
    });
    addTextareaSetting(container, {
      name: "除外するフォルダ",
      desc: "フォルダのパスを1行ずつ入力します。",
      value: config.excludeFolders.join("\n"),
      rows: 3,
      onChange: (value) => ctx.update({ excludeFolders: toStringList(value) })
    });
    new Setting(container).setName("並べ替えの基準")
      .addDropdown((dropdown) => dropdown
        .addOptions({ mtime: "最近の更新", ctime: "作成が新しい順" })
        .setValue(config.sortBy)
        .onChange((value) => ctx.update({ sortBy: value === "ctime" ? "ctime" : "mtime" })));
    new Setting(container).setName("保存先フォルダを表示")
      .addToggle((toggle) => toggle.setValue(config.showFolder).onChange((value) => ctx.update({ showFolder: value })));
  }
};
