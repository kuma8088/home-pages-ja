// Modified by kuma8088 on 2026-12-24: Japanese localization.
import { App, Modal, Notice, PluginSettingTab, Setting, TFile } from "obsidian";
import type HomePagesPlugin from "./main";
import type { HomePage, HomePagesSettings, WidgetInstance } from "./types";
import { createId } from "./utils/id";
import { ConfirmModal, MAX_COLUMNS, MAX_ROWS, PromptModal } from "./ui/modals";
import { addPathSetting } from "./ui/settingHelpers";
import { createWidgetInstance, isWidgetKind } from "./widgets/registry";
import { PasteWidgetModal } from "./widgets/userLoader";

export const SETTINGS_VERSION = 1;

export const DEFAULT_SETTINGS: HomePagesSettings = {
  version: SETTINGS_VERSION,
  pages: [],
  activePageId: "",
  openOnStartup: true,
  openInNewTab: true,
  rowHeight: 40,
  gap: 16,
  maxWidth: 1400,
  alwaysShowPageTabs: true,
  customWidgetsFolder: "",
  autoAddCustomWidgets: true,
  seenCustomWidgetKinds: []
};

/** 默认首页：复刻“场景·首页｜个人主页”的布局。 */
export function createDefaultPage(name = "ホーム"): HomePage {
  return {
    id: createId("page"),
    name,
    widgets: [
      createWidgetInstance("hero", { w: 12, h: 4, title: "おかえりなさい" }),
      createWidgetInstance("recent", { w: 4, h: 6 }),
      createWidgetInstance("quicklinks", { w: 4, h: 6 }),
      createWidgetInstance("countdown", { w: 4, h: 3, title: "製品リリース" }),
      createWidgetInstance("quote", { w: 4, h: 3 }),
      // 三个数据源组件放在同一页，不再单开“聚合”页面。
      createWidgetInstance("duowei", { w: 6, h: 7, title: "タスクと予定" }),
      createWidgetInstance("annotations", { w: 6, h: 7, title: "注釈と復習" }),
      createWidgetInstance("wechat", { w: 6, h: 7, title: "WeChat 受信トレイ" }),
      createWidgetInstance("kanban", { w: 6, h: 7, title: "今日のタスクボード" }),
      createWidgetInstance("habit", { w: 6, h: 7 }),
      createWidgetInstance("stats", { w: 6, h: 4 }),
      createWidgetInstance("onthisday", { w: 6, h: 3 })
    ]
  };
}

export function sanitizeWidget(raw: unknown): WidgetInstance | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Partial<WidgetInstance>;
  if (!isWidgetKind(value.kind)) return null;
  const widget = createWidgetInstance(value.kind, {
    id: typeof value.id === "string" && value.id ? value.id : undefined,
    title: typeof value.title === "string" && value.title.trim() ? value.title.trim() : undefined,
    w: clamp(value.w, 1, MAX_COLUMNS),
    h: clamp(value.h, 1, MAX_ROWS),
    config: value.config && typeof value.config === "object" ? value.config : {}
  });
  if (typeof value.provider === "string" && value.provider.trim()) widget.provider = value.provider.trim();
  return widget;
}

export function sanitizePage(raw: unknown, fallbackName: string): HomePage | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Partial<HomePage>;
  const widgets = Array.isArray(value.widgets)
    ? value.widgets.map(sanitizeWidget).filter((widget): widget is WidgetInstance => widget !== null)
    : [];
  return {
    id: typeof value.id === "string" && value.id ? value.id : createId("page"),
    name: typeof value.name === "string" && value.name.trim() ? value.name.trim() : fallbackName,
    widgets
  };
}

export function sanitizeSettings(raw: unknown): HomePagesSettings {
  const value = (raw && typeof raw === "object" ? raw : {}) as Partial<HomePagesSettings>;
  const pages = Array.isArray(value.pages)
    ? value.pages.map((page, index) => sanitizePage(page, `ページ ${index + 1}`)).filter((page): page is HomePage => page !== null)
    : [];
  const settings: HomePagesSettings = {
    version: SETTINGS_VERSION,
    pages: pages.length > 0 ? pages : [createDefaultPage()],
    activePageId: typeof value.activePageId === "string" ? value.activePageId : "",
    openOnStartup: value.openOnStartup ?? DEFAULT_SETTINGS.openOnStartup,
    openInNewTab: value.openInNewTab ?? DEFAULT_SETTINGS.openInNewTab,
    rowHeight: clamp(value.rowHeight, 24, 96) ?? DEFAULT_SETTINGS.rowHeight,
    gap: clamp(value.gap, 4, 40) ?? DEFAULT_SETTINGS.gap,
    maxWidth: clamp(value.maxWidth, 0, 4000) ?? DEFAULT_SETTINGS.maxWidth,
    alwaysShowPageTabs: value.alwaysShowPageTabs ?? DEFAULT_SETTINGS.alwaysShowPageTabs,
    customWidgetsFolder:
      typeof value.customWidgetsFolder === "string" ? value.customWidgetsFolder.trim() : DEFAULT_SETTINGS.customWidgetsFolder,
    autoAddCustomWidgets: value.autoAddCustomWidgets ?? DEFAULT_SETTINGS.autoAddCustomWidgets,
    seenCustomWidgetKinds: Array.isArray(value.seenCustomWidgetKinds)
      ? [...new Set(value.seenCustomWidgetKinds.filter((kind): kind is string => typeof kind === "string"))]
      : []
  };
  if (!settings.pages.some((page) => page.id === settings.activePageId)) settings.activePageId = settings.pages[0].id;
  return settings;
}

function clamp(value: unknown, min: number, max: number): number | undefined {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return undefined;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

export class HomePagesSettingTab extends PluginSettingTab {
  constructor(app: App, private readonly plugin: HomePagesPlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("hp-settings-tab");
    const settings = this.plugin.settings;

    new Setting(containerEl).setName("起動時にホームを開く")
      .setDesc("Obsidianの起動時にホームを自動で開きます。")
      .addToggle((toggle) => toggle.setValue(settings.openOnStartup).onChange(async (value) => {
        settings.openOnStartup = value;
        await this.plugin.saveSettings();
      }));
    new Setting(containerEl).setName("新しいタブで開く")
      .setDesc("オフにすると、現在のタブでホームを開きます。")
      .addToggle((toggle) => toggle.setValue(settings.openInNewTab).onChange(async (value) => {
        settings.openInNewTab = value;
        await this.plugin.saveSettings();
      }));

    new Setting(containerEl).setName("グリッドレイアウト").setHeading();
    new Setting(containerEl).setName("行の高さ").setDesc("ウィジェットの高さの基準になる1行の高さをピクセルで指定します。")
      .addSlider((slider) => slider.setLimits(24, 96, 2).setValue(settings.rowHeight).setDynamicTooltip().onChange(async (value) => {
        settings.rowHeight = value;
        await this.plugin.saveSettings();
        this.plugin.refreshViews({ layoutOnly: true });
      }));
    new Setting(containerEl).setName("余白").setDesc("ウィジェット間の余白（ピクセル）。")
      .addSlider((slider) => slider.setLimits(4, 40, 2).setValue(settings.gap).setDynamicTooltip().onChange(async (value) => {
        settings.gap = value;
        await this.plugin.saveSettings();
        this.plugin.refreshViews({ layoutOnly: true });
      }));
    new Setting(containerEl).setName("コンテンツの最大幅").setDesc("ピクセル単位で指定します。0でウィンドウ幅いっぱいに表示します。")
      .addText((text) => text.setValue(String(settings.maxWidth)).onChange(async (value) => {
        const parsed = clamp(value, 0, 4000);
        if (parsed === undefined) return;
        settings.maxWidth = parsed;
        await this.plugin.saveSettings();
        this.plugin.refreshViews({ layoutOnly: true });
      }));
    new Setting(containerEl).setName("ページのタブを常に表示")
      .setDesc("オフの場合は、ページが複数あるときと編集中だけ表示します。右端の「＋」でページを追加できます。")
      .addToggle((toggle) => toggle.setValue(settings.alwaysShowPageTabs).onChange(async (value) => {
        settings.alwaysShowPageTabs = value;
        await this.plugin.saveSettings();
        this.plugin.refreshViews({ layoutOnly: true });
      }));

    new Setting(containerEl).setName("ページ").setHeading();
    containerEl.createEl("p", { cls: "setting-item-description", text: "「仕事」「暮らし」などのページを作り、上部のタブで切り替えられます。ホームの「レイアウトを編集」でウィジェットを追加し、順番やサイズ、設定を変更できます。" });
    for (const page of settings.pages) {
      const row = new Setting(containerEl).setName(page.name).setDesc(`${page.widgets.length}個のウィジェット${page.id === settings.activePageId ? " ・ 表示中" : ""}`);
      row.addButton((button) => button.setButtonText("名前を変更").onClick(() => {
        new PromptModal(this.app, { title: "ページ名を変更", value: page.name }, async (value) => {
          page.name = value;
          await this.plugin.saveSettings();
          this.plugin.refreshViews({ layoutOnly: true });
          this.display();
        }).open();
      }));
      row.addButton((button) => button.setButtonText("複製").onClick(async () => {
        const copy = sanitizePage({ ...page, id: undefined, name: `${page.name} のコピー`, widgets: page.widgets.map((widget) => ({ ...widget, id: undefined })) }, `${page.name} のコピー`);
        if (!copy) return;
        settings.pages.push(copy);
        await this.plugin.saveSettings();
        this.plugin.refreshViews({ layoutOnly: true });
        this.display();
      }));
      row.addButton((button) => {
        button.setButtonText("削除").setWarning().onClick(() => {
          new ConfirmModal(this.app, { title: "ページを削除", message: `ページ「${page.name}」と、その中の${page.widgets.length}個のウィジェットを削除しますか？`, confirmText: "削除", danger: true }, async () => {
            settings.pages = settings.pages.filter((item) => item.id !== page.id);
            if (settings.pages.length === 0) settings.pages.push(createDefaultPage());
            if (settings.activePageId === page.id) settings.activePageId = settings.pages[0].id;
            await this.plugin.saveSettings();
            this.plugin.refreshViews();
            this.display();
          }).open();
        });
        button.setDisabled(settings.pages.length <= 1);
      });
    }
    new Setting(containerEl)
      .addButton((button) => button.setButtonText("＋ 空のページを作成").onClick(() => {
        new PromptModal(this.app, { title: "ページを作成", placeholder: "ページ名" }, async (value) => {
          settings.pages.push({ id: createId("page"), name: value, widgets: [] });
          await this.plugin.saveSettings();
          this.plugin.refreshViews({ layoutOnly: true });
          this.display();
        }).open();
      }))
      .addButton((button) => button.setButtonText("＋ 標準レイアウトで作成").onClick(() => {
        new PromptModal(this.app, { title: "ページを作成", placeholder: "ページ名", value: "ホーム" }, async (value) => {
          settings.pages.push(createDefaultPage(value));
          await this.plugin.saveSettings();
          this.plugin.refreshViews({ layoutOnly: true });
          this.display();
        }).open();
      }));

    new Setting(containerEl).setName("カスタムウィジェット").setHeading();
    addPathSetting(containerEl, this.app, {
      name: "カスタムウィジェットのフォルダ",
      desc: "JavaScript（.js）を置く保管庫内のフォルダです。保存した変更は自動で反映されます。",
      placeholder: "_scripts/home-pages",
      value: settings.customWidgetsFolder,
      suggest: { folders: true, files: false },
      onChange: (value) => {
        settings.customWidgetsFolder = value.trim();
      },
      onCommit: (value) => {
        settings.customWidgetsFolder = value.trim();
        void (async () => {
          await this.plugin.saveSettings();
          await this.plugin.customWidgetManager.loadAll();
        })();
      }
    });
    new Setting(containerEl).setName("新しいウィジェットをホームに自動追加")
      .setDesc("新しいスクリプトを初めて読み込むと、現在のホームに追加します。カードを削除したあとでスクリプトを変更しても再追加しません。")
      .addToggle((toggle) => toggle.setValue(settings.autoAddCustomWidgets).onChange(async (value) => {
        settings.autoAddCustomWidgets = value;
        await this.plugin.saveSettings();
      }));
    new Setting(containerEl)
      .setName("ウィジェットの開発と登録")
      .setDesc("コードの貼り付け、サンプルの作成、変更したスクリプトの再読み込みができます。")
      .addButton((button) =>
        button.setButtonText("📋 コードを貼り付けて作成").setCta().onClick(() => {
          new PasteWidgetModal(this.app, this.plugin).open();
        })
      )
      .addButton((button) =>
        button.setButtonText("📄 サンプルを作成").onClick(async () => {
          await this.plugin.customWidgetManager.createDemoTemplate();
          this.display();
        })
      )
      .addButton((button) =>
        button.setButtonText("🔄 再スキャンして読み込む").onClick(async () => {
          const count = await this.plugin.customWidgetManager.loadAll();
          new Notice(`Home Pages で読み込んだカスタムウィジェットは${count}件です。`);
        })
      );

    const loadedCustomWidgets = this.plugin.customWidgetManager.getLoadedWidgets();
    new Setting(containerEl).setName("インストール済みのウィジェット").setHeading();
    if (loadedCustomWidgets.length === 0) {
      new Setting(containerEl)
        .setName("カスタムウィジェットはありません")
        .setDesc("登録済みのウィジェットが見つかりません。上のボタンからコードを貼り付けるか、サンプルを作成してください。");
    } else {
      for (const w of loadedCustomWidgets) {
        new Setting(containerEl)
          .setName(w.name)
          .setDesc(`${w.description ? `${w.description} — ` : ""}ID ${w.kind} ｜ ファイル ${w.filePath}`)
          .addButton((button) =>
            button.setButtonText("📄 コードを開く").onClick(async () => {
              const file = this.app.vault.getAbstractFileByPath(w.filePath);
              if (file instanceof TFile) {
                const leaf = this.app.workspace.getLeaf(false);
                await leaf.openFile(file);
              } else {
                new Notice(`ファイルが見つかりません ${w.filePath}`);
              }
            })
          )
          .addButton((button) =>
            button
              .setButtonText("🗑️ 削除")
              .setWarning()
              .onClick(() => {
                this.plugin.customWidgetManager.promptDeleteWidget(w.kind, () => {
                  this.display();
                });
              })
          );
      }
    }

    new Setting(containerEl).setName("バックアップと移行").setHeading();
    new Setting(containerEl).setName("レイアウトを書き出す").setDesc("全ページとウィジェットの設定をJSON形式でコピーします。")
      .addButton((button) => button.setButtonText("クリップボードにコピー").onClick(async () => {
        const payload = JSON.stringify({ version: SETTINGS_VERSION, pages: settings.pages }, null, 2);
        try {
          await navigator.clipboard.writeText(payload);
          new Notice("レイアウトのJSONをコピーしました");
        } catch {
          new TextModal(this.app, "レイアウトを書き出す", payload).open();
        }
      }));
    new Setting(containerEl).setName("レイアウトを読み込む").setDesc("書き出したJSONを貼り付けてください。既存のページの後ろに追加します。")
      .addButton((button) => button.setButtonText("貼り付けて読み込む").onClick(() => {
        new ImportModal(this.app, async (text) => {
          try {
            const parsed = JSON.parse(text) as { pages?: unknown } | unknown[];
            const rawPages = Array.isArray(parsed) ? parsed : Array.isArray(parsed.pages) ? ((parsed as { pages: unknown[] }).pages) : [parsed];
            const pages = rawPages
              .map((page, index) => sanitizePage(page, `読み込んだページ ${index + 1}`))
              .filter((page): page is HomePage => page !== null)
              .map((page) => ({ ...page, id: createId("page"), widgets: page.widgets.map((widget) => ({ ...widget, id: createId(widget.kind) })) }));
            if (pages.length === 0) throw new Error("読み込めるページがありません");
            settings.pages.push(...pages);
            await this.plugin.saveSettings();
            this.plugin.refreshViews({ layoutOnly: true });
            this.display();
            new Notice(`読み込んだページは${pages.length}件です。`);
          } catch (error) {
            new Notice(`読み込みに失敗しました ${error instanceof Error ? error.message : String(error)}`);
          }
        }).open();
      }));
    new Setting(containerEl).setName("標準レイアウトに戻す").setDesc("すべてのページを削除し、標準のホームを作り直します。習慣の記録などのローカルデータも消去されます。")
      .addButton((button) => button.setButtonText("リセット").setWarning().onClick(() => {
        new ConfirmModal(this.app, { title: "レイアウトをリセット", message: "全ページを削除して標準のホームに戻しますか？ この操作は取り消せません。", confirmText: "リセット", danger: true }, async () => {
          settings.pages = [createDefaultPage()];
          settings.activePageId = settings.pages[0].id;
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
          this.display();
        }).open();
      }));
  }
}

class TextModal extends Modal {
  constructor(app: App, private readonly title: string, private readonly text: string) {
    super(app);
  }

  onOpen(): void {
    this.titleEl.setText(this.title);
    const area = this.contentEl.createEl("textarea", { cls: "hp-json-area" });
    area.value = this.text;
    area.readOnly = true;
    area.rows = 18;
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

class ImportModal extends Modal {
  constructor(app: App, private readonly onSubmit: (text: string) => Promise<void>) {
    super(app);
  }

  onOpen(): void {
    this.titleEl.setText("レイアウトのJSONを読み込む");
    const area = this.contentEl.createEl("textarea", { cls: "hp-json-area", attr: { placeholder: "JSONを貼り付けてください" } });
    area.rows = 16;
    new Setting(this.contentEl)
      .addButton((button) => button.setButtonText("キャンセル").onClick(() => this.close()))
      .addButton((button) => button.setButtonText("読み込む").setCta().onClick(async () => {
        const text = area.value.trim();
        if (!text) return;
        await this.onSubmit(text);
        this.close();
      }));
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
