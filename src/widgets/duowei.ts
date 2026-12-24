// Modified by kuma8088 on 2026-12-24: Japanese localization.
import { Component, MarkdownRenderer, Setting, TFile, setIcon } from "obsidian";
import { formatRelativeTime } from "../utils/date";
import { bindInternalLinks, isAnyPluginEnabled } from "../utils/plugins";
import { addNumberSetting, addPathSetting, addSectionHeading, addTextareaSetting } from "../ui/settingHelpers";
import { renderEmpty } from "../ui/dom";
import { WidgetContext, WidgetDefinition, clampInt, normalizeWith, toStringList } from "./types";
import { docCache, fieldByName, formatValue, loadDoc, selectRecords, titleFieldOf, type DuoweiDoc, type DuoweiField } from "./duoweiCore";
import { SECTION_META, buildDigest, type DigestSection } from "./duoweiDigest";

/** 已知会注册 `duowei` 代码块渲染器的多维表格插件 id。 */
const DUOWEI_PLUGIN_IDS = ["duowei-table-pro", "duowei-table", "duowei-table-basic", "obsidian-multidimensional-table"];

export interface DuoweiConfig extends Record<string, unknown> {
  path: string;
  /** digest=跨表格情报摘要；records=单表记录列表；embed=交给多维表格插件渲染（视图 / 仪表盘图表）。 */
  mode: "digest" | "records" | "embed";
  // ---- digest ----
  folder: string;
  excludeTables: string[];
  dateFieldNames: string[];
  upcomingDays: number;
  overdueDays: number;
  recentDays: number;
  sectionLimit: number;
  sections: DigestSection[];
  // ---- embed ----
  view: string;
  chart: string;
  chartType: "" | "number" | "bar" | "pie" | "line";
  fields: string[];
  // ---- records ----
  titleField: string;
  showFields: string[];
  filterField: string;
  filterValue: string;
  dateField: string;
  dateRange: "all" | "today" | "week" | "upcoming" | "overdue";
  sortField: string;
  sortDir: "asc" | "desc";
  limit: number;
}

const DEFAULTS: DuoweiConfig = {
  path: "",
  mode: "digest",
  folder: "",
  excludeTables: [],
  dateFieldNames: [],
  upcomingDays: 7,
  overdueDays: 30,
  recentDays: 3,
  sectionLimit: 6,
  sections: ["overdue", "today", "upcoming", "active", "recent"],
  view: "",
  chart: "",
  chartType: "",
  fields: [],
  titleField: "",
  showFields: [],
  filterField: "",
  filterValue: "",
  dateField: "",
  dateRange: "all",
  sortField: "",
  sortDir: "asc",
  limit: 10
};

// ---- 渲染 ----------------------------------------------------------------

async function renderEmbed(body: HTMLElement, ctx: WidgetContext<DuoweiConfig>, file: TFile): Promise<void> {
  const { app, config } = ctx;
  const lines = [`path: ${file.path}`];
  if (config.view.trim()) lines.push(`view: ${config.view.trim()}`);
  if (config.chart.trim()) lines.push(`widget: ${config.chart.trim()}`);
  if (config.chartType) lines.push(`type: ${config.chartType}`);
  if (config.limit) lines.push(`limit: ${Math.min(100, config.limit)}`);
  if (config.fields.length > 0) lines.push(`fields: ${config.fields.join(", ")}`);
  const source = "```duowei\n" + lines.join("\n") + "\n```";
  const wrap = body.createDiv({ cls: "hp-duowei-embed markdown-rendered" });
  const child = new Component();
  ctx.component.addChild(child);
  ctx.registerCleanup(() => ctx.component.removeChild(child));
  await MarkdownRenderer.render(app, source, wrap, file.path, child);
  bindInternalLinks(wrap, app, file.path);
}

function renderRecords(body: HTMLElement, ctx: WidgetContext<DuoweiConfig>, doc: DuoweiDoc, file: TFile): void {
  const { config } = ctx;
  if (doc.source && doc.records.length === 0) {
    body.createDiv({ cls: "hp-empty", text: "保管庫をデータソースにする表では、表示時にレコードを生成します。「埋め込み」モードを使ってください。" });
    return;
  }
  const records = selectRecords(doc, config);
  const titleField = titleFieldOf(doc, config);
  const showFields = config.showFields.map((name) => fieldByName(doc, name)).filter((field): field is DuoweiField => !!field && field.id !== titleField?.id);
  const list = body.createDiv({ cls: "hp-list hp-duowei-list" });
  if (records.length === 0) {
    list.createDiv({ cls: "hp-empty", text: "条件に合うレコードはありません" });
    return;
  }
  for (const record of records) {
    const row = list.createDiv({ cls: "hp-list-row is-clickable hp-duowei-row" });
    const text = row.createDiv({ cls: "hp-list-text" });
    const title = titleField ? formatValue(titleField, record.values[titleField.id]).map((chip) => chip.text).join(" ") : record.id;
    text.createDiv({ cls: "hp-list-title", text: title || "（無題）" });
    const chips = text.createDiv({ cls: "hp-duowei-chips" });
    for (const field of showFields) {
      for (const chip of formatValue(field, record.values[field.id])) {
        const el = chips.createSpan({ cls: `hp-duowei-chip${chip.color ? " has-color" : ""}`, text: chip.text, attr: { title: field.name } });
        if (chip.color) el.style.setProperty("--hp-chip-color", chip.color);
      }
    }
    if (chips.childElementCount === 0) chips.remove();
    const updated = Date.parse(record.updatedAt ?? "");
    if (Number.isFinite(updated)) row.createSpan({ cls: "hp-list-meta", text: formatRelativeTime(updated) });
    row.addEventListener("click", (event) => {
      if (record.notePath) void ctx.openPath(record.notePath, { event });
      else void ctx.openPath(file.path, { event });
    });
  }
}

const ALL_SECTIONS: DigestSection[] = ["overdue", "today", "upcoming", "active", "recent"];

async function renderDigest(body: HTMLElement, ctx: WidgetContext<DuoweiConfig>): Promise<void> {
  const { app, config } = ctx;
  const result = await buildDigest(app, {
    folder: config.folder,
    excludeTables: config.excludeTables,
    dateFieldNames: config.dateFieldNames,
    upcomingDays: config.upcomingDays,
    overdueDays: config.overdueDays,
    recentDays: config.recentDays,
    sectionLimit: config.sectionLimit,
    sections: config.sections
  });
  if (!ctx.isAlive()) return;
  ctx.setSubtitle(`${result.tables}表 · ${result.items.length}件`);
  if (result.scanned === 0) {
    renderEmpty(body, { icon: "table-2", text: config.folder ? `フォルダ「${config.folder}」には .duowei 形式の表がありません` : "保管庫に .duowei 形式の表がありません。多次元テーブルで日付またはステータスのフィールドを持つ表を作ると、ここにタスクが自動で表示されます。" });
    return;
  }
  const wrap = body.createDiv({ cls: "hp-digest" });
  const summary = wrap.createDiv({ cls: "hp-digest-summary" });
  for (const section of ALL_SECTIONS) {
    if (!config.sections.includes(section)) continue;
    const meta = SECTION_META[section];
    const pill = summary.createDiv({ cls: `hp-digest-pill${result.totals[section] > 0 ? " has-items" : ""}` });
    pill.style.setProperty("--hp-tone", meta.tone);
    setIcon(pill.createSpan({ cls: "hp-digest-pill-icon" }), meta.icon);
    pill.createSpan({ text: `${meta.label} ${result.totals[section]}` });
  }
  if (result.items.length === 0) {
    renderEmpty(wrap, { icon: "check-circle-2", text: "期限切れ、期限間近、進行中のレコードはありません。" });
    return;
  }
  const list = wrap.createDiv({ cls: "hp-digest-list" });
  let current: DigestSection | null = null;
  for (const item of result.items) {
    if (item.section !== current) {
      current = item.section;
      const meta = SECTION_META[item.section];
      const head = list.createDiv({ cls: "hp-digest-head" });
      head.style.setProperty("--hp-tone", meta.tone);
      setIcon(head.createSpan({ cls: "hp-digest-head-icon" }), meta.icon);
      head.createSpan({ text: meta.label });
      const total = result.totals[item.section];
      head.createSpan({ cls: "hp-digest-head-count", text: total > config.sectionLimit ? `${config.sectionLimit} / ${total}` : String(total) });
    }
    const row = list.createDiv({ cls: "hp-digest-row is-clickable", attr: { title: item.notePath ?? item.tablePath } });
    row.style.setProperty("--hp-tone", SECTION_META[item.section].tone);
    const text = row.createDiv({ cls: "hp-digest-text" });
    text.createDiv({ cls: "hp-digest-title", text: item.title });
    const meta = text.createDiv({ cls: "hp-digest-meta" });
    meta.createSpan({ cls: "hp-digest-table", text: item.tableName });
    if (item.dateText) meta.createSpan({ cls: "hp-digest-date", text: item.dateText });
    if (item.status) {
      const chip = meta.createSpan({ cls: `hp-duowei-chip${item.status.color ? " has-color" : ""}`, text: item.status.text });
      if (item.status.color) chip.style.setProperty("--hp-chip-color", item.status.color);
    }
    row.addEventListener("click", (event) => void ctx.openPath(item.notePath ?? item.tablePath, { event }));
  }
}

export const duoweiWidget: WidgetDefinition<DuoweiConfig> = {
  kind: "duowei",
  name: "タスクと予定（多次元テーブル）",
  description: "保管庫内のすべての .duowei 形式の表から、期限切れ、今日、まもなく期限、進行中、最近更新したタスクをまとめます。1つの表のレコード一覧や埋め込みビューにも切り替えられます。",
  icon: "table-2",
  accent: "#0ea5e9",
  defaultSize: { w: 6, h: 6 },
  defaultConfig: () => ({ ...DEFAULTS, fields: [], showFields: [] }),
  normalizeConfig: (raw) => {
    const config = normalizeWith(DEFAULTS, raw);
    config.mode = config.mode === "embed" || config.mode === "records" ? config.mode : "digest";
    config.excludeTables = toStringList(config.excludeTables, 50);
    config.dateFieldNames = toStringList(config.dateFieldNames, 10);
    config.upcomingDays = clampInt(config.upcomingDays, 0, 90, DEFAULTS.upcomingDays);
    config.overdueDays = clampInt(config.overdueDays, 0, 365, DEFAULTS.overdueDays);
    config.recentDays = clampInt(config.recentDays, 0, 30, DEFAULTS.recentDays);
    config.sectionLimit = clampInt(config.sectionLimit, 1, 30, DEFAULTS.sectionLimit);
    config.sections = toStringList(config.sections, 5).filter((section): section is DigestSection => ALL_SECTIONS.includes(section as DigestSection));
    if (config.sections.length === 0) config.sections = [...ALL_SECTIONS];
    config.chartType = ["number", "bar", "pie", "line"].includes(config.chartType) ? config.chartType : "";
    config.fields = toStringList(config.fields, 20);
    config.showFields = toStringList(config.showFields, 10);
    config.dateRange = ["today", "week", "upcoming", "overdue"].includes(config.dateRange) ? config.dateRange : "all";
    config.sortDir = config.sortDir === "desc" ? "desc" : "asc";
    config.limit = clampInt(config.limit, 1, 100, DEFAULTS.limit);
    return config;
  },

  async render(body, ctx) {
    const { app, config } = ctx;
    if (config.mode === "digest") {
      await renderDigest(body, ctx);
      return;
    }
    const path = config.path.trim();
    const file = path ? app.vault.getAbstractFileByPath(path) : null;
    if (!(file instanceof TFile)) {
      ctx.setSubtitle("");
      body.createDiv({ cls: "hp-empty", text: path ? `表が見つかりません：${path}` : "右上の歯車をクリックして .duowei 形式の表を選んでください" });
      return;
    }
    const doc = await loadDoc(app, file.path);
    if (!ctx.isAlive()) return;
    if (!doc) {
      body.createDiv({ cls: "hp-empty", text: "この .duowei ファイルを解析できません" });
      return;
    }
    ctx.setSubtitle(`${doc.name || file.basename} · ${doc.records.length}件`);
    const pluginReady = isAnyPluginEnabled(app, DUOWEI_PLUGIN_IDS);
    if (config.mode === "embed" && pluginReady) {
      await renderEmbed(body, ctx, file);
    } else {
      if (config.mode === "embed") {
        body.createDiv({ cls: "hp-duowei-warn", text: "多次元テーブルプラグインが見つからないため、レコード一覧に切り替えました。" });
      }
      renderRecords(body, ctx, doc, file);
    }
    if (!ctx.isAlive()) return;
    const open = body.createDiv({ cls: "hp-note-open", text: "表を開く ↗" });
    open.addEventListener("click", (event) => void ctx.openPath(file.path, { event }));
  },

  renderSettings(container, ctx) {
    const { config } = ctx;
    new Setting(container).setName("表示方法")
      .setDesc("「概要」では保管庫内のすべての表から、今日、期限切れ、まもなく期限、進行中、最近更新したレコードをまとめます。「レコード一覧」では1つの表を表示し、フィールドで絞り込めます。「埋め込み」では指定したビューやグラフを表示します。多次元テーブルプラグインを有効にしてください。")
      .addDropdown((dropdown) => dropdown
        .addOptions({ digest: "概要（複数の表）", records: "1つの表のレコード一覧", embed: "表のビューやグラフを埋め込む" })
        .setValue(config.mode)
        .onChange((value) => {
          ctx.update({ mode: value === "embed" || value === "records" ? value : "digest" });
          ctx.refresh();
        }));

    if (config.mode === "digest") {
      addSectionHeading(container, "概要の設定");
      addPathSetting(container, ctx.app, {
        name: "対象フォルダ",
        desc: "このフォルダ内の .duowei 形式の表だけを調べます。空欄なら保管庫全体が対象です。バックアップとWeChat受信箱の表は自動で除外します。",
        value: config.folder,
        suggest: { files: false, folders: true },
        onChange: (value) => ctx.update({ folder: value })
      });
      addTextareaSetting(container, {
        name: "除外する表",
        desc: ".duowei ファイルのパスまたはフォルダを1行に1つ入力します。",
        value: config.excludeTables.join("\n"),
        rows: 2,
        onChange: (value) => ctx.update({ excludeTables: toStringList(value, 50) })
      });
      addTextareaSetting(container, {
        name: "予定日のフィールド名",
        desc: "1行に1つ入力します。空欄なら「截止」「到期」「开始」「日期」などを自動検出し、受信日時、作成日時、更新日時は除外します。",
        value: config.dateFieldNames.join("\n"),
        rows: 2,
        onChange: (value) => ctx.update({ dateFieldNames: toStringList(value, 10) })
      });
      const sectionLabels: Array<[DigestSection, string]> = [
        ["overdue", "期限超過"], ["today", "今日"], ["upcoming", "まもなく期限"], ["active", "進行中（ステータスフィールド）"], ["recent", "更新が新しい順"]
      ];
      for (const [section, label] of sectionLabels) {
        new Setting(container).setName(`表示する項目「${label}」`)
          .addToggle((toggle) => toggle.setValue(config.sections.includes(section)).onChange((value) => {
            const next = config.sections.filter((item) => item !== section);
            if (value) next.push(section);
            ctx.update({ sections: next });
          }));
      }
      addNumberSetting(container, { name: "期限間近とする日数（今日から何日先まで）", value: config.upcomingDays, min: 0, max: 90, onChange: (value) => ctx.update({ upcomingDays: value }) });
      addNumberSetting(container, { name: "期限切れの表示期間（過去何日分）", value: config.overdueDays, min: 0, max: 365, step: 5, onChange: (value) => ctx.update({ overdueDays: value }) });
      addNumberSetting(container, { name: "最近の更新の表示期間（過去何日分）", value: config.recentDays, min: 0, max: 30, onChange: (value) => ctx.update({ recentDays: value }) });
      addNumberSetting(container, { name: "セクションごとの最大表示件数", value: config.sectionLimit, min: 1, max: 30, onChange: (value) => ctx.update({ sectionLimit: value }) });
      return;
    }

    addPathSetting(container, ctx.app, {
      name: "表のファイル",
      value: config.path,
      placeholder: "xxx.duowei",
      suggest: { files: true, extensions: ["duowei"] },
      onChange: (value) => ctx.update({ path: value }),
      onCommit: (value) => {
        if (!value) return;
        void loadDoc(ctx.app, value).then(() => ctx.refresh());
      }
    });

    const doc = config.path.trim() ? docCache.get(config.path.trim())?.doc ?? null : null;
    if (config.path.trim() && !docCache.has(config.path.trim())) {
      void loadDoc(ctx.app, config.path.trim()).then(() => ctx.refresh());
    }
    const fieldOptions: Record<string, string> = { "": "（使用しない）" };
    for (const field of doc?.fields ?? []) fieldOptions[field.name] = `${field.name}（${field.type}）`;
    const fieldDropdown = (name: string, desc: string, key: keyof DuoweiConfig, filter?: (field: DuoweiField) => boolean): void => {
      const options: Record<string, string> = { ...fieldOptions };
      if (filter && doc) {
        for (const field of doc.fields) if (!filter(field)) delete options[field.name];
      }
      const setting = new Setting(container).setName(name).setDesc(desc);
      if (doc) {
        setting.addDropdown((dropdown) => dropdown.addOptions(options).setValue(String(config[key] ?? "")).onChange((value) => ctx.update({ [key]: value })));
      } else {
        setting.addText((text) => text.setValue(String(config[key] ?? "")).setPlaceholder("フィールド名").onChange((value) => ctx.update({ [key]: value.trim() })));
      }
    };

    if (config.mode === "embed") {
      addSectionHeading(container, "埋め込み設定");
      const viewSetting = new Setting(container).setName("ビュー").setDesc("空欄なら最初のビューを使います。");
      if (doc?.views?.length) {
        const options: Record<string, string> = { "": "（既定のビュー）" };
        for (const view of doc.views) options[view.name] = `${view.name}（${view.type}）`;
        viewSetting.addDropdown((dropdown) => dropdown.addOptions(options).setValue(config.view).onChange((value) => ctx.update({ view: value })));
      } else {
        viewSetting.addText((text) => text.setValue(config.view).onChange((value) => ctx.update({ view: value.trim() })));
      }
      new Setting(container).setName("ダッシュボードのグラフ").setDesc("ダッシュボードのグラフのタイトルを入力すると、そのグラフだけを表示します。空欄なら表を表示します。")
        .addText((text) => text.setValue(config.chart).onChange((value) => ctx.update({ chart: value.trim() })));
      new Setting(container).setName("グラフの種類を変更")
        .addDropdown((dropdown) => dropdown
          .addOptions({ "": "グラフの設定に従う", number: "数値", bar: "棒グラフ", pie: "円グラフ", line: "折れ線グラフ" })
          .setValue(config.chartType)
          .onChange((value) => ctx.update({ chartType: (["number", "bar", "pie", "line"].includes(value) ? value : "") as DuoweiConfig["chartType"] })));
      addNumberSetting(container, { name: "最大行数", value: Math.min(100, config.limit), min: 1, max: 100, onChange: (value) => ctx.update({ limit: value }) });
      addTextareaSetting(container, {
        name: "表示する列を絞り込む",
        desc: "フィールド名を1行に1つ入力します。空欄ならビューの先頭6列を表示します。",
        value: config.fields.join("\n"),
        rows: 3,
        onChange: (value) => ctx.update({ fields: toStringList(value, 20) })
      });
      return;
    }

    addSectionHeading(container, "レコード一覧の設定");
    if (!doc && config.path.trim()) container.createDiv({ cls: "setting-item-description", text: "表のフィールドを読み込み中…" });
    fieldDropdown("タイトルフィールド", "各レコードの見出しに使うフィールドです。空欄なら表のタイトルフィールドを使います。", "titleField");
    addTextareaSetting(container, {
      name: "追加で表示するフィールド",
      desc: doc ? `フィールド名を1行に1つ入力します。候補：${doc.fields.map((field) => field.name).join("、")}` : "フィールド名を1行に1つ入力します。",
      value: config.showFields.join("\n"),
      rows: 3,
      onChange: (value) => ctx.update({ showFields: toStringList(value, 10) })
    });
    fieldDropdown("絞り込みに使うフィールド", "単一選択、複数選択、チェックボックス、テキストの各フィールドで絞り込めます。", "filterField");
    const filterField = doc ? fieldByName(doc, config.filterField) : undefined;
    const filterSetting = new Setting(container).setName("絞り込む値").setDesc("単一選択と複数選択では選択肢の名前、チェックボックスでは true または false を入力します。テキストは部分一致で検索します。");
    if (filterField?.options?.length) {
      const options: Record<string, string> = { "": "（指定なし）" };
      for (const option of filterField.options) options[option.name] = option.name;
      filterSetting.addDropdown((dropdown) => dropdown.addOptions(options).setValue(config.filterValue).onChange((value) => ctx.update({ filterValue: value })));
    } else {
      filterSetting.addText((text) => text.setValue(config.filterValue).onChange((value) => ctx.update({ filterValue: value.trim() })));
    }
    fieldDropdown("日付フィールド", "下の日付範囲と組み合わせると、「今日の予定」や「今週が期限」のレコードを表示できます。", "dateField", (field) => ["date", "dateTime", "createdTime", "updatedTime", "text"].includes(field.type));
    new Setting(container).setName("日付範囲")
      .addDropdown((dropdown) => dropdown
        .addOptions({ all: "すべて", today: "今日", week: "今後7日間", upcoming: "今日以降", overdue: "期限切れ" })
        .setValue(config.dateRange)
        .onChange((value) => ctx.update({ dateRange: (["today", "week", "upcoming", "overdue"].includes(value) ? value : "all") as DuoweiConfig["dateRange"] })));
    fieldDropdown("並べ替えに使うフィールド", "空欄なら日付フィールドで並べ替えます。日付フィールドもなければ更新日時が新しい順に並べます。", "sortField");
    new Setting(container).setName("並べ替えの順序")
      .addDropdown((dropdown) => dropdown.addOptions({ asc: "昇順", desc: "降順" }).setValue(config.sortDir).onChange((value) => ctx.update({ sortDir: value === "desc" ? "desc" : "asc" })));
    addNumberSetting(container, { name: "最大表示件数", value: config.limit, min: 1, max: 100, onChange: (value) => ctx.update({ limit: value }) });
  }
};
