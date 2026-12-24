// Modified by kuma8088 on 2026-12-24: Japanese localization.
import { Setting } from "obsidian";
import { daysBetweenToday, isIsoDate } from "../utils/date";
import { addDateSetting } from "../ui/settingHelpers";
import { WidgetDefinition, normalizeWith } from "./types";

export interface CountdownConfig extends Record<string, unknown> {
  target: string;
  mode: "until" | "since";
  note: string;
}

const DEFAULTS: CountdownConfig = { target: "", mode: "until", note: "" };

export const countdownWidget: WidgetDefinition<CountdownConfig> = {
  kind: "countdown",
  name: "カウントダウン",
  description: "目標日までの残り日数や、記念日からの経過日数を表示します。",
  icon: "hourglass",
  accent: "#e11d48",
  defaultSize: { w: 4, h: 3 },
  defaultConfig: () => ({ ...DEFAULTS }),
  normalizeConfig: (raw) => {
    const config = normalizeWith(DEFAULTS, raw);
    config.mode = config.mode === "since" ? "since" : "until";
    return config;
  },

  render(body, ctx) {
    const { config } = ctx;
    const wrap = body.createDiv({ cls: "hp-countdown" });
    if (!isIsoDate(config.target)) {
      ctx.setSubtitle("目標日が未設定です");
      wrap.createDiv({ cls: "hp-empty", text: "右上の歯車をクリックして目標日を設定してください" });
      return;
    }
    ctx.setSubtitle(config.target);
    const raw = daysBetweenToday(config.target);
    const overdue = config.mode === "until" && raw < 0;
    wrap.toggleClass("is-overdue", overdue);
    wrap.toggleClass("is-today", raw === 0);
    const number = wrap.createDiv({ cls: "hp-countdown-num" });
    number.createSpan({ cls: "hp-countdown-value", text: String(Math.abs(raw)) });
    number.createSpan({ cls: "hp-countdown-unit", text: "日" });
    const verb = config.mode === "since" ? "経過日数" : overdue ? "期限超過" : raw === 0 ? "いよいよ今日です" : "目標日まであと";
    wrap.createDiv({ cls: "hp-countdown-label", text: `${verb} · ${config.target}` });
    if (config.note.trim()) wrap.createDiv({ cls: "hp-countdown-note", text: config.note.trim() });
  },

  renderSettings(container, ctx) {
    const { config } = ctx;
    addDateSetting(container, { name: "目標日", value: config.target, onChange: (value) => ctx.update({ target: value }) });
    new Setting(container).setName("日数の数え方")
      .addDropdown((dropdown) => dropdown
        .addOptions({ until: "カウントダウン（あとN日）", since: "カウントアップ（N日経過）" })
        .setValue(config.mode)
        .onChange((value) => ctx.update({ mode: value === "since" ? "since" : "until" })));
    new Setting(container).setName("メモ").setDesc("数字の下に表示するひとことです。")
      .addText((text) => text.setValue(config.note).onChange((value) => ctx.update({ note: value })));
  }
};
