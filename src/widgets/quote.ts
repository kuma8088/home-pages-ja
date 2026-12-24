// Modified by kuma8088 on 2026-12-24: Japanese localization.
import { App, Setting, TFile, setIcon } from "obsidian";
import { dayOfYear } from "../utils/date";
import { addPathSetting, addTextareaSetting } from "../ui/settingHelpers";
import { WidgetDefinition, normalizeWith, toStringList } from "./types";

export interface QuoteConfig extends Record<string, unknown> {
  source: string;
  mode: "daily" | "random";
  quotes: string[];
}

const BUILTIN_QUOTES = [
  "急がば回れ。",
  "木を植えるのにいちばんいい時は10年前。次にいいのは今だ。",
  "一日一歩。積み重ねた努力は無駄にならない。",
  "簡単なことをとことん極めるのは、簡単なことじゃない。",
  "小さな一歩を重ねてこそ、千里の道も歩き通せる。",
  "書き残すのは、安心して忘れ、必要なときに思い出せるようにするため。",
  "今日も一日、大切に過ごそうね。"
];

const DEFAULTS: QuoteConfig = { source: "", mode: "daily", quotes: [] };

async function loadQuotes(ctx: { app: App; config: QuoteConfig }): Promise<{ lines: string[]; label: string; path?: string }> {
  const { app, config } = ctx;
  const path = config.source.trim();
  if (path) {
    const file = app.vault.getAbstractFileByPath(path);
    if (file instanceof TFile) {
      try {
        const lines = (await app.vault.cachedRead(file))
          .split(/\r?\n/g)
          .map((line) => line.replace(/^\s*(?:[-*+]|\d+\.|>)\s*/, "").trim())
          .filter((line) => line.length > 0 && !line.startsWith("#") && !line.startsWith("---") && !line.startsWith("```"));
        if (lines.length > 0) return { lines, label: file.basename, path };
      } catch (error) {
        console.error("Home Pages: failed to read quote source", error);
      }
    }
  }
  if (config.quotes.length > 0) return { lines: config.quotes, label: "自分で登録した言葉" };
  return { lines: BUILTIN_QUOTES, label: "標準の言葉" };
}

export const quoteWidget: WidgetDefinition<QuoteConfig> = {
  kind: "quote",
  name: "今日のひとこと",
  description: "指定したノート（1行にひとつ）か、自分で登録したリストから、毎日ひとつ言葉を選びます。",
  icon: "quote",
  accent: "#16a34a",
  defaultSize: { w: 4, h: 3 },
  defaultConfig: () => ({ ...DEFAULTS, quotes: [] }),
  normalizeConfig: (raw) => {
    const config = normalizeWith(DEFAULTS, raw);
    config.mode = config.mode === "random" ? "random" : "daily";
    config.quotes = toStringList(config.quotes, 500);
    return config;
  },

  async render(body, ctx) {
    const { lines, label, path } = await loadQuotes(ctx);
    if (!ctx.isAlive()) return;
    ctx.setSubtitle(label);
    const wrap = body.createDiv({ cls: "hp-quote" });
    const text = wrap.createDiv({ cls: "hp-quote-text" });
    let index = ctx.config.mode === "random" ? Math.floor(Math.random() * lines.length) : dayOfYear() % lines.length;
    text.setText(lines[index]);
    const footer = wrap.createDiv({ cls: "hp-quote-footer" });
    const shuffle = footer.createEl("button", { cls: "clickable-icon hp-quote-shuffle", attr: { "aria-label": "別の言葉を表示", type: "button" } });
    setIcon(shuffle, "shuffle");
    shuffle.addEventListener("click", () => {
      if (lines.length <= 1) return;
      let next = index;
      while (next === index) next = Math.floor(Math.random() * lines.length);
      index = next;
      text.setText(lines[index]);
    });
    const source = footer.createSpan({ cls: `hp-quote-source${path ? " is-clickable" : ""}`, text: `— ${label}` });
    if (path) source.addEventListener("click", (event) => void ctx.openPath(path, { event }));
  },

  renderSettings(container, ctx) {
    const { config } = ctx;
    addPathSetting(container, ctx.app, {
      name: "言葉を読み込むノート",
      desc: "1行にひとつ書きます。箇条書きの記号は自動で取り除きます。空欄にすると、下で登録した言葉か標準の言葉を使います。",
      value: config.source,
      suggest: { files: true, extensions: ["md"] },
      onChange: (value) => ctx.update({ source: value })
    });
    new Setting(container).setName("選び方")
      .addDropdown((dropdown) => dropdown
        .addOptions({ daily: "1日ごとに固定", random: "開くたびにランダムに選ぶ" })
        .setValue(config.mode)
        .onChange((value) => ctx.update({ mode: value === "random" ? "random" : "daily" })));
    addTextareaSetting(container, {
      name: "自分で登録した言葉",
      desc: "1行にひとつ入力します。ノートを指定していない場合に使います。",
      value: config.quotes.join("\n"),
      rows: 6,
      onChange: (value) => ctx.update({ quotes: toStringList(value, 500) })
    });
  }
};
