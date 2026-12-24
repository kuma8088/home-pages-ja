// Modified by kuma8088 on 2026-12-24: Japanese localization.
import { Setting, TFile, setIcon } from "obsidian";
import { clockLabel, dateLabel, daysBetweenToday, greetingForHour, greetingIcon, isIsoDate } from "../utils/date";
import { earliestVaultDay, getTagCount } from "../utils/vault";
import { WeatherQuery, WeatherSource, fetchWeather, isWeatherSource, searchWeatherLocations } from "../utils/weather";
import { addDateSetting, addPathSetting, addSectionHeading } from "../ui/settingHelpers";
import { WidgetDefinition, WidgetSettingsContext, normalizeWith } from "./types";

export interface HeroConfig extends Record<string, unknown> {
  name: string;
  city: string;
  /** 天气数据源：中国气象局（默认，县区级）/ Open-Meteo / 和风天气。 */
  weatherSource: WeatherSource;
  /** 选定的位置 id（站号 / LocationID / 坐标）；留空按城市名自动匹配。 */
  weatherLocation: string;
  weatherLocationLabel: string;
  qweatherHost: string;
  qweatherKey: string;
  image: string;
  showGreeting: boolean;
  showMeta: boolean;
  showClock: boolean;
  showSeconds: boolean;
  showWeather: boolean;
  showVaultAge: boolean;
  showCountdown: boolean;
  /** 库龄起算日；留空自动取最早文件。 */
  since: string;
  target: string;
  targetLabel: string;
  countdownMode: "until" | "since";
}

const DEFAULTS: HeroConfig = {
  name: "",
  city: "",
  weatherSource: "cma",
  weatherLocation: "",
  weatherLocationLabel: "",
  qweatherHost: "",
  qweatherKey: "",
  image: "",
  showGreeting: true,
  showMeta: true,
  showClock: true,
  showSeconds: false,
  showWeather: true,
  showVaultAge: true,
  showCountdown: true,
  since: "",
  target: "",
  targetLabel: "目標",
  countdownMode: "until"
};

export const heroWidget: WidgetDefinition<HeroConfig> = {
  kind: "hero",
  name: "ウェルカムバナー",
  description: "あいさつ、時計、天気、保管庫の利用日数、目標日までのカウントダウンを表示します。",
  icon: "sunrise",
  accent: "#7c3aed",
  defaultSize: { w: 12, h: 4 },
  defaultConfig: () => ({ ...DEFAULTS }),
  normalizeConfig: (raw) => {
    const config = normalizeWith(DEFAULTS, raw);
    config.countdownMode = config.countdownMode === "since" ? "since" : "until";
    if (!isWeatherSource(config.weatherSource)) config.weatherSource = "cma";
    return config;
  },

  render(body, ctx) {
    const { app, config } = ctx;
    const now = new Date();
    ctx.setSubtitle(dateLabel(now));

    body.addClass("hp-hero");
    if (config.image.trim()) {
      const file = app.vault.getAbstractFileByPath(config.image.trim());
      if (file instanceof TFile) {
        body.addClass("has-image");
        body.style.setProperty("--hp-hero-image", `url("${app.vault.getResourcePath(file).replace(/["\\]/g, "")}")`);
      }
    }

    const top = body.createDiv({ cls: "hp-hero-top" });
    const left = top.createDiv({ cls: "hp-hero-left" });
    if (config.showGreeting) {
      const greeting = greetingForHour(now.getHours());
      const line = left.createDiv({ cls: "hp-hero-greeting" });
      setIcon(line.createSpan({ cls: "hp-hero-greeting-icon" }), greetingIcon(greeting));
      line.createSpan({ text: greeting });
      if (config.name.trim()) {
        line.createSpan({ text: "，" });
        line.createSpan({ cls: "hp-hero-name", text: config.name.trim() });
      }
    }
    if (config.showMeta) {
      const meta = left.createDiv({ cls: "hp-hero-meta" });
      addMeta(meta, "file-text", `${app.vault.getMarkdownFiles().length.toLocaleString()}件のノート`);
      addMeta(meta, "tag", `${getTagCount(app).toLocaleString()}個のタグ`);
    }

    const wantWeather = config.showWeather && config.city.trim().length > 0;
    if (config.showClock || wantWeather) {
      const right = top.createDiv({ cls: "hp-hero-clockbox" });
      if (config.showClock) {
        const clock = right.createDiv({ cls: "hp-hero-clock" });
        const date = right.createDiv({ cls: "hp-hero-date" });
        const paint = (current: Date): void => {
          clock.setText(clockLabel(current));
          if (config.showSeconds) clock.createSpan({ cls: "hp-hero-clock-seconds", text: `:${String(current.getSeconds()).padStart(2, "0")}` });
          date.setText(dateLabel(current));
        };
        paint(now);
        ctx.registerInterval(() => paint(new Date()), 1000);
      }
      if (wantWeather) {
        const box = right.createDiv({ cls: "hp-hero-weather" });
        void fetchWeather(weatherQuery(config)).then((weather) => {
          if (!ctx.isAlive() || !weather) return;
          const line = box.createDiv({ cls: "hp-hero-weather-line" });
          setIcon(line.createSpan({ cls: "hp-hero-weather-icon" }), weather.icon);
          line.createSpan({ cls: "hp-hero-weather-temp", text: `${weather.tempC}°` });
          line.createSpan({ cls: "hp-hero-weather-text", text: weather.text });
          const range = weather.high !== undefined && weather.low !== undefined ? ` · ${weather.low}~${weather.high}°` : "";
          box.createDiv({ cls: "hp-hero-weather-meta", text: `体感温度 ${weather.feelsC}°${range} · ${weather.city}` });
          // 按名称自动匹配到的位置记下来，之后直接按 id 取，不再每次解析地名。
          if (weather.resolved && !config.weatherLocation) {
            void ctx.saveConfig({ weatherLocation: weather.resolved.id, weatherLocationLabel: `${weather.resolved.name} · ${weather.resolved.detail}` });
          }
        });
      }
    }

    const chips = body.createDiv({ cls: "hp-hero-chips" });
    if (config.showVaultAge) {
      const since = isIsoDate(config.since) ? config.since : earliestVaultDay(app);
      if (since) {
        const days = Math.max(0, -daysBetweenToday(since));
        addChip(chips, "sprout", `知識の庭を育て始めて${days.toLocaleString()}日`, `開始日 ${since}`);
      }
    }
    if (config.showCountdown && isIsoDate(config.target)) {
      const raw = daysBetweenToday(config.target);
      const label = config.targetLabel.trim() || "目標";
      const text = config.countdownMode === "since"
        ? `${label}経過日数 ${Math.abs(raw)}日`
        : raw < 0
          ? `${label}超過日数 ${Math.abs(raw)}日`
          : raw === 0
            ? `${label}いよいよ今日です`
            : `目標「${label}」まであと${raw}日`;
      addChip(chips, "flag", text, config.target);
    }
    if (chips.childElementCount === 0) chips.remove();
  },

  renderSettings(container, ctx) {
    const { config } = ctx;
    new Setting(container).setName("呼び名").setDesc("あいさつに添える名前です。空欄にすると時間帯に合わせたあいさつだけを表示します。")
      .addText((text) => text.setValue(config.name).onChange((value) => ctx.update({ name: value })));
    addPathSetting(container, ctx.app, {
      name: "バナーの背景画像",
      desc: "保管庫内の画像のパスです。空欄にするとグラデーションを使います。",
      value: config.image,
      suggest: { files: true, extensions: ["png", "jpg", "jpeg", "gif", "webp", "svg", "avif"] },
      onChange: (value) => ctx.update({ image: value })
    });

    addSectionHeading(container, "表示内容");
    const toggles: Array<[keyof HeroConfig, string]> = [
      ["showGreeting", "あいさつ"],
      ["showMeta", "ノート数とタグ数"],
      ["showClock", "時計"],
      ["showSeconds", "秒を表示"],
      ["showVaultAge", "保管庫の利用日数バッジ"],
      ["showCountdown", "カウントダウンバッジ"]
    ];
    for (const [key, label] of toggles) {
      new Setting(container).setName(label)
        .addToggle((toggle) => toggle.setValue(Boolean(config[key])).onChange((value) => ctx.update({ [key]: value })));
    }

    addSectionHeading(container, "天気");
    new Setting(container).setName("天気を表示").setDesc("インターネット接続が必要です。データは30分間キャッシュします。")
      .addToggle((toggle) => toggle.setValue(config.showWeather).onChange((value) => ctx.update({ showWeather: value })));
    new Setting(container).setName("データの取得元")
      .setDesc("中国気象局は中国の県・区単位の観測所に対応し、キーは不要です。Open-Meteo は世界各地に対応し、キーは不要です。中国語の県名を使う場合は観測所を手動で選ぶか、座標を入力してください。QWeather には専用の API ホストと API キーが必要です。")
      .addDropdown((dropdown) => dropdown
        .addOptions({ cma: "中国気象局（既定）", openmeteo: "Open-Meteo", qweather: "QWeather" })
        .setValue(config.weatherSource)
        .onChange((value) => {
          ctx.update({ weatherSource: isWeatherSource(value) ? value : "cma", weatherLocation: "", weatherLocationLabel: "" });
          ctx.refresh();
        }));
    if (config.weatherSource === "qweather") {
      new Setting(container).setName("QWeather の API ホスト").setDesc("管理画面の「設定」にある専用アドレスを入力します。例：abc123.xy.qweatherapi.com")
        .addText((text) => {
          text.setPlaceholder("xxx.qweatherapi.com").setValue(config.qweatherHost).onChange((value) => ctx.update({ qweatherHost: value.trim() }));
          text.inputEl.addClass("hp-setting-input-wide");
        });
      new Setting(container).setName("QWeather の API キー")
        .addText((text) => {
          text.setValue(config.qweatherKey).onChange((value) => ctx.update({ qweatherKey: value.trim() }));
          text.inputEl.type = "password";
          text.inputEl.addClass("hp-setting-input-wide");
        });
    }
    renderCitySetting(container, ctx);

    addSectionHeading(container, "保管庫の利用日数とカウントダウン");
    addDateSetting(container, {
      name: "利用日数の起算日",
      desc: "空欄にすると、保管庫内で最も古いファイルの作成日を使います。",
      value: config.since,
      onChange: (value) => ctx.update({ since: value })
    });
    addDateSetting(container, { name: "目標日", value: config.target, onChange: (value) => ctx.update({ target: value }) });
    new Setting(container).setName("目標名")
      .addText((text) => text.setValue(config.targetLabel).onChange((value) => ctx.update({ targetLabel: value })));
    new Setting(container).setName("日数の数え方")
      .addDropdown((dropdown) => dropdown
        .addOptions({ until: "カウントダウン（あとN日）", since: "カウントアップ（N日経過）" })
        .setValue(config.countdownMode)
        .onChange((value) => ctx.update({ countdownMode: value === "since" ? "since" : "until" })));
  }
};

function weatherQuery(config: HeroConfig): WeatherQuery {
  return {
    source: config.weatherSource,
    city: config.city,
    location: config.weatherLocation,
    qweatherHost: config.qweatherHost,
    qweatherKey: config.qweatherKey
  };
}

/** 城市输入 + “查找”按钮 + 候选站点列表；选定后把位置 id 写进草稿，重名地方不会再猜错。 */
function renderCitySetting(container: HTMLElement, ctx: WidgetSettingsContext<HeroConfig>): void {
  const { config } = ctx;
  const hintBySource: Record<WeatherSource, string> = {
    cma: "例：安吉、平谷、朝阳。同名の地域がある場合は「辽宁 朝阳」のように入力します。空欄にすると天気を表示しません。",
    openmeteo: "例：Tokyo、北京。「30.63,119.71」のように座標も指定できます。空欄にすると天気を表示しません。",
    qweather: "例：安吉、东城。同名の地域がある場合は「湖州 安吉」のように入力します。空欄にすると天気を表示しません。"
  };
  let input: HTMLInputElement | null = null;
  const setting = new Setting(container).setName("都市・区・県").setDesc(hintBySource[config.weatherSource]);
  setting.addText((text) => {
    input = text.inputEl;
    text.setValue(config.city).onChange((value) => {
      // 改了名字就作废之前选定的站点，重新按名字匹配。
      ctx.update({ city: value.trim(), weatherLocation: "", weatherLocationLabel: "" });
      paintStatus();
    });
    text.inputEl.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      void search();
    });
  });
  setting.addButton((button) => button.setButtonText("検索").onClick(() => void search()));

  const status = container.createDiv({ cls: "hp-weather-status" });
  const list = container.createDiv({ cls: "hp-weather-candidates" });
  const paintStatus = (): void => {
    const draft = ctx.config;
    status.setText(draft.weatherLocation
      ? `選択中：${draft.weatherLocationLabel || draft.weatherLocation}`
      : draft.city
        ? "観測所が未選択のため、名前で検索した最初の候補を使います。「検索」で手動でも選べます。"
        : "");
  };
  paintStatus();

  async function search(): Promise<void> {
    const text = (input?.value ?? ctx.config.city).trim();
    list.empty();
    if (!text) {
      status.setText("都市・区・県の名前を入力してください。");
      return;
    }
    status.setText("検索中…");
    try {
      const results = await searchWeatherLocations(weatherQuery(ctx.config), text);
      if (results.length === 0) {
        status.setText("見つかりませんでした。「县」「区」を省くか、上位の都市名で検索してください。");
        return;
      }
      status.setText("候補を選んでください：");
      for (const item of results) {
        const pill = list.createEl("button", { cls: "hp-pill hp-weather-candidate", attr: { type: "button" } });
        pill.createSpan({ cls: "hp-weather-candidate-name", text: item.name });
        if (item.detail) pill.createSpan({ cls: "hp-weather-candidate-detail", text: item.detail });
        pill.toggleClass("is-active", item.id === ctx.config.weatherLocation);
        pill.addEventListener("click", () => {
          ctx.update({ city: item.name, weatherLocation: item.id, weatherLocationLabel: `${item.name} · ${item.detail}` });
          if (input) input.value = item.name;
          for (const sibling of Array.from(list.children)) sibling.toggleClass("is-active", sibling === pill);
          paintStatus();
        });
      }
    } catch (error) {
      status.setText(`検索に失敗しました：${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

function addMeta(parent: HTMLElement, icon: string, text: string): void {
  const item = parent.createSpan({ cls: "hp-hero-meta-item" });
  setIcon(item.createSpan({ cls: "hp-hero-meta-icon" }), icon);
  item.createSpan({ text });
}

function addChip(parent: HTMLElement, icon: string, text: string, title?: string): void {
  const chip = parent.createDiv({ cls: "hp-hero-chip" });
  if (title) chip.setAttribute("title", title);
  setIcon(chip.createSpan({ cls: "hp-hero-chip-icon" }), icon);
  chip.createSpan({ text });
}
