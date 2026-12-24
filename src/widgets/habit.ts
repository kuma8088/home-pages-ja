// Modified by kuma8088 on 2026-12-24: Japanese localization.
import { App, Notice, Setting, TFile, setIcon } from "obsidian";
import { MONTH_LABELS, buildRecentDays, parseIsoDate, toIsoDate, todayIso } from "../utils/date";
import { findDailyNote, getOrCreateDailyNote } from "../utils/vault";
import { addTextareaSetting } from "../ui/settingHelpers";
import { WidgetContext, WidgetDefinition, normalizeWith, toStringList } from "./types";

export type HabitRange = "week" | "month" | "year";

export interface HabitConfig extends Record<string, unknown> {
  habits: string[];
  range: HabitRange;
  /** plugin=存在插件数据里；daily=读写当天日记的“## 习惯打卡”任务块。 */
  storage: "plugin" | "daily";
  checkins: Record<string, string[]>;
  heading: string;
}

const DEFAULTS: HabitConfig = {
  habits: ["早起", "运动", "阅读", "复盘"],
  range: "year",
  storage: "plugin",
  checkins: {},
  heading: "## 习惯打卡"
};

const RANGE_DAYS: Record<HabitRange, number> = { week: 7, month: 30, year: 371 };
const RANGE_LABEL: Record<HabitRange, string> = { week: "過去7日間", month: "過去30日間", year: "過去1年間" };

export const habitWidget: WidgetDefinition<HabitConfig> = {
  kind: "habit",
  name: "習慣の記録",
  description: "今日の習慣を記録し、GitHub風のヒートマップで表示します。記録はプラグイン内かデイリーノートに保存できます。",
  icon: "badge-check",
  accent: "#16a34a",
  defaultSize: { w: 6, h: 7 },
  defaultConfig: () => ({ ...DEFAULTS, habits: [...DEFAULTS.habits], checkins: {} }),
  normalizeConfig: (raw) => {
    const config = normalizeWith(DEFAULTS, raw);
    config.habits = toStringList(config.habits, 12);
    if (config.habits.length === 0) config.habits = [...DEFAULTS.habits];
    config.range = config.range === "week" || config.range === "month" ? config.range : "year";
    config.storage = config.storage === "daily" ? "daily" : "plugin";
    config.heading = config.heading.trim() || DEFAULTS.heading;
    const checkins: Record<string, string[]> = {};
    for (const [date, list] of Object.entries(config.checkins ?? {})) {
      if (parseIsoDate(date) && Array.isArray(list)) checkins[date] = list.map((item) => String(item));
    }
    config.checkins = checkins;
    return config;
  },

  async render(body, ctx) {
    const { config } = ctx;
    const today = todayIso();
    const days = buildRecentDays(RANGE_DAYS[config.range]);
    const doneByDate = await loadCheckins(ctx.app, config, days);
    if (!ctx.isAlive()) return;
    ctx.setSubtitle(`${config.storage === "daily" ? "Daily Note" : "ローカルに記録"} · ${RANGE_LABEL[config.range]}`);

    const wrap = body.createDiv({ cls: `hp-habit is-range-${config.range}` });
    const toolbar = wrap.createDiv({ cls: "hp-habit-toolbar" });
    // 本地记录有完整历史；Daily Note 模式只读取了当前范围内的日记，连续天数最多数到范围开头。
    const habitSet = new Set(config.habits);
    const streak = config.storage === "plugin"
      ? habitStreak((iso) => (config.checkins[iso] ?? []).some((habit) => habitSet.has(habit)), today)
      : habitStreak((iso) => (doneByDate.get(iso)?.size ?? 0) > 0, today, days.length);
    if (streak > 0) {
      const badge = toolbar.createSpan({ cls: "hp-habit-streak", attr: { title: "連続で記録した日数（今日の分が未記録でも連続日数は途切れません）" } });
      setIcon(badge.createSpan({ cls: "hp-habit-streak-icon" }), "flame");
      badge.createSpan({ text: `連続${streak}日` });
    }
    const noteButton = toolbar.createEl("button", { cls: "hp-pill", text: "デイリーノート", attr: { type: "button", title: "今日のデイリーノートを開く" } });
    noteButton.addEventListener("click", () => void openDaily(ctx, today));
    for (const range of ["week", "month", "year"] as HabitRange[]) {
      const button = toolbar.createEl("button", {
        cls: `hp-pill${config.range === range ? " is-active" : ""}`,
        text: range === "week" ? "週" : range === "month" ? "月" : "年",
        attr: { type: "button" }
      });
      button.addEventListener("click", () => {
        if (config.range === range) return;
        void ctx.saveConfig({ range }).then(() => ctx.rerender());
      });
    }

    const todayRow = wrap.createDiv({ cls: "hp-habit-today" });
    todayRow.createDiv({ cls: "hp-habit-today-label", text: "今日" });
    const todaySet = doneByDate.get(today) ?? new Set<string>();
    for (const habit of config.habits) {
      const done = todaySet.has(habit);
      const chip = todayRow.createEl("button", { cls: `hp-habit-chip${done ? " is-done" : ""}`, attr: { type: "button" } });
      setIcon(chip.createSpan({ cls: "hp-habit-chip-icon" }), done ? "check" : "circle");
      chip.createSpan({ text: habit });
      chip.addEventListener("click", () => void toggleCheckin(ctx, today, habit, !done));
    }

    renderCalendar(wrap, ctx, days, doneByDate, today);
  },

  renderSettings(container, ctx) {
    const { config } = ctx;
    addTextareaSetting(container, {
      name: "習慣の一覧",
      desc: "1行に1つずつ、最大12件まで入力できます。",
      value: config.habits.join("\n"),
      rows: 5,
      onChange: (value) => ctx.update({ habits: toStringList(value, 12) })
    });
    new Setting(container).setName("既定の表示期間")
      .addDropdown((dropdown) => dropdown
        .addOptions({ week: "過去7日間", month: "過去30日間", year: "過去1年間" })
        .setValue(config.range)
        .onChange((value) => ctx.update({ range: value === "week" || value === "month" ? value : "year" })));
    new Setting(container).setName("データの保存先")
      .setDesc("ローカル記録は設定不要で、プラグイン内に保存します。デイリーノートを選ぶと、当日のノートで習慣のチェックリストを読み書きします。フォルダと日付形式はコアプラグイン「デイリーノート」の設定に従います。")
      .addDropdown((dropdown) => dropdown
        .addOptions({ plugin: "ローカル記録（プラグイン内）", daily: "デイリーノート" })
        .setValue(config.storage)
        .onChange((value) => ctx.update({ storage: value === "daily" ? "daily" : "plugin" })));
    new Setting(container).setName("習慣を記録する見出し").setDesc("デイリーノートで使う見出しです。この見出しの下にある - [ ] のタスクを習慣として扱います。")
      .addText((text) => text.setValue(config.heading).onChange((value) => ctx.update({ heading: value.trim() || DEFAULTS.heading })));
    const count = Object.values(config.checkins).reduce((sum, list) => sum + list.length, 0);
    new Setting(container).setName("ローカルの習慣記録をすべて削除").setDesc(`ローカル記録は現在${count}件です。デイリーノートには影響しません。`)
      .addButton((button) => button.setButtonText("すべて削除").setWarning().onClick(() => {
        ctx.update({ checkins: {} });
        ctx.refresh();
        new Notice("設定を保存するとローカルの習慣記録がすべて削除されます");
      }));
  }
};

/** 截至今天的连续打卡天数；今天还没打卡时从昨天往回数，不算中断。 */
export function habitStreak(isDone: (iso: string) => boolean, today: string, limit = 3660): number {
  const cursor = parseIsoDate(today);
  if (!cursor) return 0;
  if (!isDone(today)) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (streak < limit && isDone(toIsoDate(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

async function loadCheckins(app: App, config: HabitConfig, days: string[]): Promise<Map<string, Set<string>>> {
  const habitSet = new Set(config.habits);
  const result = new Map<string, Set<string>>();
  if (config.storage === "plugin") {
    for (const date of days) {
      result.set(date, new Set((config.checkins[date] ?? []).filter((name) => habitSet.has(name))));
    }
    return result;
  }
  await mapWithConcurrency(days, 6, async (date) => {
    const file = findDailyNote(app, date);
    const done = file ? await readDoneFromDaily(app, file, config.heading) : [];
    result.set(date, new Set(done.filter((name) => habitSet.has(name))));
  });
  return result;
}

async function toggleCheckin(
  ctx: WidgetContext<HabitConfig>,
  date: string,
  habit: string,
  checked: boolean,
  rerender = true
): Promise<void> {
  const { config } = ctx;
  if (config.storage === "plugin") {
    const checkins = { ...config.checkins };
    const current = new Set(checkins[date] ?? []);
    if (checked) current.add(habit);
    else current.delete(habit);
    checkins[date] = [...current];
    await ctx.saveConfig({ checkins });
    if (rerender) ctx.rerender();
    return;
  }
  try {
    const file = await getOrCreateDailyNote(ctx.app, date);
    await ctx.app.vault.process(file, (source) => updateHabitBlock(source, config.heading, config.habits, habit, checked));
    ctx.rerender();
  } catch (error) {
    console.error("Home Pages: failed to write habit checkin", error);
    new Notice("デイリーノートに書き込めませんでした。デイリーノートの設定を確認してください");
  }
}

async function openDaily(ctx: WidgetContext<HabitConfig>, date: string): Promise<void> {
  try {
    const file = await getOrCreateDailyNote(ctx.app, date);
    await ctx.openPath(file.path);
  } catch (error) {
    console.error("Home Pages: failed to open daily note", error);
    new Notice("デイリーノートを開けませんでした");
  }
}

function renderCalendar(
  wrap: HTMLElement,
  ctx: WidgetContext<HabitConfig>,
  days: string[],
  doneByDate: Map<string, Set<string>>,
  today: string
): void {
  const total = Math.max(1, ctx.config.habits.length);
  const first = parseIsoDate(days[0]);
  const startDow = first ? first.getDay() : 0;
  const weeks = Math.ceil((startDow + days.length) / 7);
  const padded: Array<string | null> = [];
  for (let i = 0; i < startDow; i++) padded.push(null);
  for (const day of days) padded.push(day);
  while (padded.length < weeks * 7) padded.push(null);

  // 每列第一个有效日期落在新月份时标注月份。
  const monthLabels: string[] = Array.from({ length: weeks }, () => "");
  let lastMonth = -1;
  for (let week = 0; week < weeks; week++) {
    for (let row = 0; row < 7; row++) {
      const day = padded[week * 7 + row];
      if (!day) continue;
      const month = parseIsoDate(day)?.getMonth() ?? -1;
      if (month !== lastMonth) {
        monthLabels[week] = MONTH_LABELS[month] ?? "";
        lastMonth = month;
      }
      break;
    }
  }

  const cal = wrap.createDiv({ cls: "hp-habit-cal" });
  const dow = cal.createDiv({ cls: "hp-habit-dow" });
  for (const label of ["日", "月", "火", "水", "木", "金", "土"]) dow.createDiv({ cls: "hp-habit-dow-label", text: label });
  const right = cal.createDiv({ cls: "hp-habit-cal-right" });
  const monthRow = right.createDiv({ cls: "hp-habit-month-row" });
  monthRow.style.gridTemplateColumns = `repeat(${weeks}, var(--hp-cell))`;
  for (const label of monthLabels) monthRow.createDiv({ cls: "hp-habit-month-label", text: label });
  const grid = right.createDiv({ cls: "hp-habit-grid" });
  for (const day of padded) {
    if (!day) {
      grid.createDiv({ cls: "hp-habit-cell is-empty" });
      continue;
    }
    const done = doneByDate.get(day)?.size ?? 0;
    const level = done <= 0 ? 0 : Math.max(1, Math.min(4, Math.ceil((done / total) * 4)));
    const cell = grid.createDiv({
      cls: `hp-habit-cell level-${level}${day === today ? " is-today" : ""}`,
      attr: { title: `${day} · ${done}/${total}` }
    });
    if (ctx.config.storage === "daily") {
      cell.addEventListener("click", () => void openDaily(ctx, day));
    } else {
      cell.addEventListener("click", () => openDayEditor(ctx, day, doneByDate.get(day) ?? new Set(), cell));
    }
  }
  window.requestAnimationFrame(() => {
    cal.scrollLeft = cal.scrollWidth;
  });
}

/** 本地记录模式下，点热力图格子可以补打卡：弹出一个小面板勾选，关闭时再重绘。 */
function openDayEditor(ctx: WidgetContext<HabitConfig>, date: string, done: Set<string>, anchor: HTMLElement): void {
  document.querySelector(".hp-habit-popover")?.remove();
  const popover = document.body.createDiv({ cls: "hp-habit-popover" });
  popover.createDiv({ cls: "hp-habit-popover-title", text: date });
  let dirty = false;
  for (const habit of ctx.config.habits) {
    const row = popover.createEl("label", { cls: "hp-habit-popover-row" });
    const checkbox = row.createEl("input", { attr: { type: "checkbox" } });
    checkbox.checked = done.has(habit);
    row.createSpan({ text: habit });
    checkbox.addEventListener("change", () => {
      dirty = true;
      void toggleCheckin(ctx, date, habit, checkbox.checked, false);
    });
  }
  let closed = false;
  const close = (rerender: boolean): void => {
    if (closed) return;
    closed = true;
    popover.remove();
    document.removeEventListener("mousedown", onDown, true);
    document.removeEventListener("keydown", onKey, true);
    if (rerender && dirty) ctx.rerender();
  };
  const onDown = (event: MouseEvent): void => {
    if (!popover.contains(event.target as Node)) close(true);
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === "Escape") close(true);
  };
  window.setTimeout(() => {
    document.addEventListener("mousedown", onDown, true);
    document.addEventListener("keydown", onKey, true);
  }, 0);
  ctx.registerCleanup(() => close(false));
  const rect = anchor.getBoundingClientRect();
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - popover.offsetWidth - 8));
  const below = rect.bottom + 6;
  const top = below + popover.offsetHeight > window.innerHeight - 8 ? rect.top - 8 - popover.offsetHeight : below;
  popover.style.left = `${left}px`;
  popover.style.top = `${Math.max(8, top)}px`;
}

// ---- Daily Note 读写 --------------------------------------------------------

async function readDoneFromDaily(app: App, file: TFile, heading: string): Promise<string[]> {
  let source = "";
  try {
    source = await app.vault.cachedRead(file);
  } catch {
    return [];
  }
  const block = getHabitBlock(source, heading);
  if (block !== null) {
    const done: string[] = [];
    for (const line of block.split(/\r?\n/g)) {
      const item = parseHabitLine(line);
      if (item?.done) done.push(item.name);
    }
    return done;
  }
  // 兼容 frontmatter habits: [早起, 阅读] 或 habits: {早起: true}。
  const raw: unknown = app.metadataCache.getFileCache(file)?.frontmatter?.habits;
  if (Array.isArray(raw)) return (raw as unknown[]).map((item) => String(item).trim()).filter(Boolean);
  if (raw && typeof raw === "object") {
    return Object.entries(raw as Record<string, unknown>)
      .filter(([, value]) => value === true || value === "true" || value === 1)
      .map(([key]) => key);
  }
  return [];
}

function getHabitBlock(source: string, heading: string): string | null {
  const lines = source.split(/\r?\n/g);
  const headingIndex = lines.findIndex((line) => line.trim() === heading);
  if (headingIndex < 0) return null;
  const collected: string[] = [];
  for (let index = headingIndex + 1; index < lines.length; index++) {
    if (/^#{1,6}\s/.test(lines[index])) break;
    collected.push(lines[index]);
  }
  return collected.join("\n");
}

function parseHabitLine(line: string): { name: string; done: boolean } | null {
  const match = line.match(/^\s*[-*+]\s+\[([ xX])\]\s+(.+?)\s*$/);
  if (!match) return null;
  const name = match[2].trim().split(/\s+[A-Za-z][\w-]*::/)[0]?.trim();
  if (!name) return null;
  return { name, done: match[1].toLowerCase() === "x" };
}

function habitLine(name: string, checked: boolean): string {
  return `- [${checked ? "x" : " "}] ${name}`;
}

/** 只改动标题下的任务块；没有块则在文末追加一个完整的块。 */
export function updateHabitBlock(source: string, heading: string, habits: string[], habit: string, checked: boolean): string {
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(/\r?\n/g);
  const headingIndex = lines.findIndex((line) => line.trim() === heading);
  if (headingIndex < 0) {
    const names = toStringList([...habits, habit], 20);
    const block = [heading, ...names.map((name) => habitLine(name, name === habit ? checked : false))].join(newline);
    const trimmed = lines.join(newline).replace(/\s+$/g, "");
    return `${trimmed ? `${trimmed}${newline}${newline}` : ""}${block}${newline}`;
  }
  let sectionEnd = lines.length;
  for (let index = headingIndex + 1; index < lines.length; index++) {
    if (/^#{1,6}\s/.test(lines[index])) {
      sectionEnd = index;
      break;
    }
  }
  let found = false;
  let lastTaskIndex = headingIndex;
  for (let index = headingIndex + 1; index < sectionEnd; index++) {
    const item = parseHabitLine(lines[index]);
    if (!item) continue;
    lastTaskIndex = index;
    if (item.name === habit) {
      lines[index] = habitLine(habit, checked);
      found = true;
    }
  }
  if (!found) lines.splice(lastTaskIndex + 1, 0, habitLine(habit, checked));
  return lines.join(newline);
}

async function mapWithConcurrency<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
  let index = 0;
  const workerCount = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (index < items.length) {
      const item = items[index++];
      await worker(item);
    }
  }));
}
