// Modified by kuma8088 on 2026-12-24: Japanese localization.
import { Setting, TFile, TFolder, setIcon } from "obsidian";
import { basenameOf } from "../utils/vault";
import { addIconSetting, addPathSetting, addSectionHeading } from "../ui/settingHelpers";
import { WidgetDefinition, clampInt, normalizeWith } from "./types";

export interface QuickLink {
  path: string;
  label: string;
  icon: string;
}

export interface QuicklinksConfig extends Record<string, unknown> {
  pins: QuickLink[];
  columns: number;
}

const DEFAULTS: QuicklinksConfig = { pins: [], columns: 2 };

export const quicklinksWidget: WidgetDefinition<QuicklinksConfig> = {
  kind: "quicklinks",
  name: "ショートカット",
  description: "よく使うノートやフォルダ、ファイルをアイコン付きのタイルで固定表示します。",
  icon: "pin",
  accent: "#0d9488",
  defaultSize: { w: 4, h: 6 },
  defaultConfig: () => ({ pins: [], columns: 2 }),
  normalizeConfig: (raw) => {
    const config = normalizeWith(DEFAULTS, raw);
    config.columns = clampInt(config.columns, 1, 4, 2);
    config.pins = (Array.isArray(config.pins) ? config.pins : [])
      .map((pin) => {
        const item = (pin ?? {}) as Partial<QuickLink>;
        return { path: String(item.path ?? "").trim(), label: String(item.label ?? "").trim(), icon: String(item.icon ?? "").trim() };
      })
      .filter((pin) => pin.path);
    return config;
  },

  render(body, ctx) {
    const { app, config } = ctx;
    ctx.setSubtitle(`${config.pins.length}件のショートカット`);
    const grid = body.createDiv({ cls: "hp-quicklinks" });
    grid.style.setProperty("--hp-cols", String(config.columns));
    if (config.pins.length === 0) {
      grid.createDiv({ cls: "hp-empty", text: "右上の歯車からショートカットを追加してください" });
      return;
    }
    config.pins.forEach((pin, index) => {
      const file = app.vault.getAbstractFileByPath(pin.path);
      const isFolder = file instanceof TFolder;
      const exists = file instanceof TFile || isFolder;
      const icon = pin.icon || (isFolder ? "folder" : "file-text");
      const cell = grid.createDiv({
        cls: `hp-quicklink${exists ? " is-clickable" : " is-missing"} hp-tone-${index % 4}`,
        attr: { title: exists ? pin.path : `見つかりません：${pin.path}` }
      });
      setIcon(cell.createSpan({ cls: "hp-quicklink-icon" }), icon);
      cell.createSpan({ cls: "hp-quicklink-label", text: pin.label || basenameOf(pin.path) });
      if (exists) cell.addEventListener("click", (event) => void ctx.openPath(pin.path, { event }));
    });
  },

  renderSettings(container, ctx) {
    const { config } = ctx;
    new Setting(container).setName("1行あたりの列数")
      .addDropdown((dropdown) => dropdown
        .addOptions({ "1": "1", "2": "2", "3": "3", "4": "4" })
        .setValue(String(config.columns))
        .onChange((value) => ctx.update({ columns: clampInt(value, 1, 4, 2) })));

    addSectionHeading(container, "ショートカット一覧");
    const pins = config.pins.map((pin) => ({ ...pin }));
    const commit = (): void => ctx.update({ pins: pins.map((pin) => ({ ...pin })) });

    pins.forEach((pin, index) => {
      const card = container.createDiv({ cls: "hp-pin-editor" });
      const head = card.createDiv({ cls: "hp-pin-editor-head" });
      head.createSpan({ cls: "hp-pin-editor-index", text: `#${index + 1}` });
      const actions = head.createDiv({ cls: "hp-pin-editor-actions" });
      const moveUp = actions.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "上へ移動", type: "button" } });
      setIcon(moveUp, "arrow-up");
      moveUp.disabled = index === 0;
      moveUp.addEventListener("click", () => {
        [pins[index - 1], pins[index]] = [pins[index], pins[index - 1]];
        commit();
        ctx.refresh();
      });
      const moveDown = actions.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "下へ移動", type: "button" } });
      setIcon(moveDown, "arrow-down");
      moveDown.disabled = index === pins.length - 1;
      moveDown.addEventListener("click", () => {
        [pins[index + 1], pins[index]] = [pins[index], pins[index + 1]];
        commit();
        ctx.refresh();
      });
      const remove = actions.createEl("button", { cls: "clickable-icon hp-danger", attr: { "aria-label": "削除", type: "button" } });
      setIcon(remove, "trash-2");
      remove.addEventListener("click", () => {
        pins.splice(index, 1);
        commit();
        ctx.refresh();
      });

      addPathSetting(card, ctx.app, {
        name: "パス",
        value: pin.path,
        placeholder: "ノート / フォルダ / 任意のファイル",
        suggest: { files: true, folders: true },
        onChange: (value) => {
          pin.path = value;
          commit();
        }
      });
      new Setting(card).setName("表示名").setDesc("空欄にするとファイル名を使います。")
        .addText((text) => text.setValue(pin.label).onChange((value) => {
          pin.label = value.trim();
          commit();
        }));
      addIconSetting(card, {
        name: "アイコン",
        value: pin.icon,
        onChange: (value) => {
          pin.icon = value;
          commit();
        }
      });
    });

    new Setting(container).addButton((button) => button.setButtonText("＋ ショートカットを追加").setCta().onClick(() => {
      pins.push({ path: "", label: "", icon: "" });
      commit();
      ctx.refresh();
    }));
  }
};
