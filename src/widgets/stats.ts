// Modified by kuma8088 on 2026-12-24: Japanese localization.
import { Setting } from "obsidian";
import { daysBetweenToday, isIsoDate } from "../utils/date";
import { earliestVaultDay, getTagCount, isExcluded } from "../utils/vault";
import { addDateSetting, addTextareaSetting } from "../ui/settingHelpers";
import { WidgetDefinition, normalizeWith, toStringList } from "./types";

export type StatTile = "notes" | "tags" | "words" | "attachments" | "folders" | "vaultAge" | "todayNotes" | "weekNotes";

export interface StatsConfig extends Record<string, unknown> {
  tiles: StatTile[];
  columns: number;
  excludeFolders: string[];
  since: string;
}

const ALL_TILES: Array<{ id: StatTile; label: string }> = [
  { id: "notes", label: "ノート" },
  { id: "tags", label: "タグ" },
  { id: "words", label: "文字数の目安" },
  { id: "attachments", label: "添付ファイル" },
  { id: "folders", label: "フォルダ" },
  { id: "vaultAge", label: "保管庫の利用日数" },
  { id: "todayNotes", label: "今日作成" },
  { id: "weekNotes", label: "今週更新" }
];

const DEFAULTS: StatsConfig = { tiles: ["notes", "tags", "words", "attachments"], columns: 2, excludeFolders: [], since: "" };

export const statsWidget: WidgetDefinition<StatsConfig> = {
  kind: "stats",
  name: "保管庫の統計",
  description: "ノート、タグ、文字数、添付ファイルなどの集計を表示します。",
  icon: "pie-chart",
  accent: "#d97706",
  defaultSize: { w: 5, h: 4 },
  defaultConfig: () => ({ ...DEFAULTS, tiles: [...DEFAULTS.tiles], excludeFolders: [] }),
  normalizeConfig: (raw) => {
    const config = normalizeWith(DEFAULTS, raw);
    const valid = new Set(ALL_TILES.map((tile) => tile.id));
    config.tiles = toStringList(config.tiles, 8).filter((tile): tile is StatTile => valid.has(tile as StatTile));
    if (config.tiles.length === 0) config.tiles = [...DEFAULTS.tiles];
    config.columns = config.columns === 3 || config.columns === 4 ? config.columns : 2;
    config.excludeFolders = toStringList(config.excludeFolders);
    return config;
  },

  render(body, ctx) {
    const { app, config } = ctx;
    ctx.setSubtitle("保管庫の概要");
    const markdown = app.vault.getMarkdownFiles().filter((file) => !isExcluded(file, config.excludeFolders));
    const all = app.vault.getFiles().filter((file) => !isExcluded(file, config.excludeFolders));
    const values: Record<StatTile, () => string> = {
      notes: () => markdown.length.toLocaleString(),
      tags: () => getTagCount(app).toLocaleString(),
      // 字数估算：Markdown 总字节 ÷ 3（中文 UTF-8 约 3 字节/字），避免逐篇读取。
      words: () => {
        const words = Math.round(markdown.reduce((sum, file) => sum + file.stat.size, 0) / 3);
        return words >= 10000 ? `${Math.round(words / 1000)}k` : words.toLocaleString();
      },
      attachments: () => Math.max(0, all.length - markdown.length).toLocaleString(),
      folders: () => app.vault.getAllLoadedFiles().filter((file) => !("extension" in file) && file.path !== "/").length.toLocaleString(),
      vaultAge: () => {
        const since = isIsoDate(config.since) ? config.since : earliestVaultDay(app);
        return since ? Math.max(0, -daysBetweenToday(since)).toLocaleString() : "—";
      },
      todayNotes: () => {
        const start = new Date();
        start.setHours(0, 0, 0, 0);
        return markdown.filter((file) => file.stat.ctime >= start.getTime()).length.toLocaleString();
      },
      weekNotes: () => {
        const since = Date.now() - 7 * 86400000;
        return markdown.filter((file) => file.stat.mtime >= since).length.toLocaleString();
      }
    };
    const grid = body.createDiv({ cls: "hp-stats" });
    grid.style.setProperty("--hp-cols", String(config.columns));
    config.tiles.forEach((tile, index) => {
      const item = grid.createDiv({ cls: `hp-stat hp-tone-${index % 4}` });
      item.createDiv({ cls: "hp-stat-value", text: values[tile]() });
      item.createDiv({ cls: "hp-stat-label", text: ALL_TILES.find((entry) => entry.id === tile)?.label ?? tile });
    });
  },

  renderSettings(container, ctx) {
    const { config } = ctx;
    new Setting(container).setName("1行あたりの列数")
      .addDropdown((dropdown) => dropdown
        .addOptions({ "2": "2", "3": "3", "4": "4" })
        .setValue(String(config.columns))
        .onChange((value) => ctx.update({ columns: Number(value) })));
    container.createEl("h4", { cls: "hp-settings-heading", text: "表示項目（選択した順に表示）" });
    for (const tile of ALL_TILES) {
      new Setting(container).setName(tile.label)
        .addToggle((toggle) => toggle.setValue(config.tiles.includes(tile.id)).onChange((value) => {
          const next = config.tiles.filter((item) => item !== tile.id);
          if (value) next.push(tile.id);
          ctx.update({ tiles: next });
        }));
    }
    addDateSetting(container, { name: "利用日数の起算日", desc: "空欄の場合は保管庫で最も古いファイルの日付を使います。", value: config.since, onChange: (value) => ctx.update({ since: value }) });
    addTextareaSetting(container, {
      name: "除外するフォルダ",
      desc: "集計から除外するフォルダを1行に1つずつ入力します。テンプレートや添付ファイルのフォルダなどを指定できます。",
      value: config.excludeFolders.join("\n"),
      rows: 3,
      onChange: (value) => ctx.update({ excludeFolders: toStringList(value) })
    });
  }
};
