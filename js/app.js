import {
  APPLIANCE_CONFIGS,
  DEFAULT_FALLBACK_URL,
  addCareLog,
  addCustomPreset,
  buildShortcutUrl,
  computeCycleStatus,
  computeHistoryStats,
  createDefaultState,
  deleteCareLog,
  deleteWashEntry,
  getActiveAppliance,
  getApplianceConfig,
  loadState,
  logWashCycle,
  normalizeState,
  parseShortcutParams,
  recordDescale,
  removePreset,
  saveState,
  setManualCount,
  switchAppliance,
  undoLastWash,
  updateAppliance,
  updateCareLog,
  updateSettings
} from "./storage.js";
import {
  CURRENCIES,
  analyzeCareNote,
  buildCareInsights,
  formatMoney,
  getCategoryMeta
} from "./care.js";
import {
  buildAppleTimerShortcutUrl,
  extendTimerState,
  formatDurationClock,
  formatPresetMinutes,
  getTimerSnapshot,
  pauseTimerState,
  playCompletionChime,
  resumeTimerState,
  startTimerState,
  stopTimerState
} from "./timer.js";

const GAUGE_CIRCUMFERENCE = 2 * Math.PI * 92; // r = 92 in index.html SVG

const BRAND_ICON_PATHS = {
  washer:
    '<rect x="3" y="2" width="18" height="20" rx="4"></rect><line x1="3" y1="7.5" x2="21" y2="7.5"></line><circle cx="7.5" cy="4.8" r="1" fill="currentColor" stroke="none"></circle><circle cx="12" cy="14.5" r="4.5"></circle><path d="M8.4 15.2c1.2-.9 2.4-.9 3.6 0s2.4.9 3.6 0"></path>',
  geyser:
    '<path d="M12 2c2.5 3.5 5 6.2 5 10a5 5 0 1 1-10 0c0-3.8 2.5-6.5 5-10z"></path><path d="M12 17a2.5 2.5 0 0 0 2.5-2.5c0-1.5-1.2-2.7-2.5-4-1.3 1.3-2.5 2.5-2.5 4A2.5 2.5 0 0 0 12 17z"></path>'
};

let state = loadState();
let currentView = "home";
let showCustomTimerBox = false;
let timerIntervalId = null;
const chimePlayedForEndAt = { washer: null, geyser: null };
let careFilter = "all";
let careSearch = "";
let careScope = "one";
let careFormIsFree = true;
let editingCareId = null;
let careManualCategory = false;
let careManualCost = false;

const $ = (id) => document.getElementById(id);

function persist(nextState) {
  state = nextState;
  saveState(state);
}

function activeApp() {
  return getActiveAppliance(state);
}

function activeConfig() {
  return getApplianceConfig(state.activeAppliance);
}

function isAppleMobileDevice() {
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function maybeStartAppleTimer(minutes, applianceId) {
  const optionId = applianceId === "washer" ? "washer-native-alarm" : "geyser-native-alarm";
  if (minutes > 0 && isAppleMobileDevice() && $(optionId).checked) {
    window.location.href = buildAppleTimerShortcutUrl(minutes, applianceId);
  }
}

function formatRelativeDate(timestamp, now = Date.now()) {
  if (typeof timestamp !== "number") return null;
  const diffMs = now - timestamp;
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin}m ago`;

  const d = new Date(timestamp);
  const today = new Date(now);
  const yesterday = new Date(now - 86400000);

  const timeStr = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (d.toDateString() === today.toDateString()) return `Today, ${timeStr}`;
  if (d.toDateString() === yesterday.toDateString()) return `Yesterday, ${timeStr}`;
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

function formatFullTimestamp(timestamp) {
  const d = new Date(timestamp);
  return d.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

function showToast(message, { undoAction = null, durationMs = 4200 } = {}) {
  const container = $("toast-container");
  const toast = document.createElement("div");
  toast.className = "toast";

  const span = document.createElement("span");
  span.textContent = message;
  toast.appendChild(span);

  if (typeof undoAction === "function") {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "toast-undo";
    btn.textContent = "Undo";
    btn.addEventListener("click", () => {
      undoAction();
      toast.remove();
    });
    toast.appendChild(btn);
  }

  container.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, durationMs);
}

function applyTheme() {
  const theme = state.globalSettings.theme || "system";
  document.documentElement.setAttribute("data-theme", theme);
  document.documentElement.setAttribute("data-appliance", state.activeAppliance);

  const icon = $("icon-theme");
  if (theme === "dark") {
    icon.innerHTML =
      '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>';
  } else if (theme === "light") {
    icon.innerHTML =
      '<circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path>';
  } else {
    icon.innerHTML =
      '<circle cx="12" cy="12" r="9"></circle><path d="M12 3v18"></path><path d="M12 8l5-3"></path><path d="M12 13l6-3.5"></path><path d="M12 18l4-2.5"></path>';
  }
}

function renderApplianceSwitcher() {
  const activeId = state.activeAppliance;
  const cfg = activeConfig();

  $("brand-icon").innerHTML = BRAND_ICON_PATHS[activeId] || BRAND_ICON_PATHS.washer;
  $("tab-home-label").textContent = cfg.shortLabel;

  ["washer", "geyser"].forEach((id) => {
    const app = state.appliances[id];
    const tab = $(`switch-${id}`);
    const isSelected = activeId === id;
    tab.classList.toggle("active", isSelected);
    tab.setAttribute("aria-selected", isSelected ? "true" : "false");

    $(`switch-${id}-name`).textContent = app.machineName;
    $(`badge-${id}-count`).textContent = `${app.currentCount}/${app.settings.thresholds.overdue}`;
    const snap = getTimerSnapshot(app.timer);
    $(`dot-${id}-timer`).hidden = snap.status !== "running";
  });
}

function switchView(viewName) {
  currentView = viewName;
  document.querySelectorAll(".view").forEach((el) => {
    el.hidden = el.id !== `view-${viewName}`;
  });
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === viewName);
  });
  if (viewName === "care") renderCareView();
  if (viewName === "history") renderHistoryView();
  if (viewName === "shortcuts") renderShortcutBuilder();
  if (viewName === "settings") renderSettingsView();
}

function renderSessionTypeChips(app, cfg) {
  const container = $("cycle-type-chips");
  container.innerHTML = "";
  const sessionTypes = cfg.sessionTypes || [];
  container.hidden = sessionTypes.length === 0;
  sessionTypes.forEach((typeName) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip";
    if (typeName === app.selectedType) btn.classList.add("active");
    btn.dataset.type = typeName;
    btn.textContent = typeName;
    btn.addEventListener("click", () => {
      persist(updateAppliance(state, app.id, (cur) => ({ ...cur, selectedType: typeName })));
      renderHeroAndStatus();
    });
    container.appendChild(btn);
  });
}

function renderHeroAndStatus() {
  const app = activeApp();
  const cfg = activeConfig();
  const { thresholds, nudgeDays } = app.settings;
  const status = computeCycleStatus(app.currentCount, thresholds, cfg.kind);

  $("header-machine-name").textContent = app.machineName;
  $("header-subtitle").textContent = `${cfg.serviceVerb} every ${thresholds.remind}–${thresholds.overdue} ${cfg.unitPlural}`;

  const hero = $("hero-card");
  hero.classList.remove("status-healthy", "status-remind", "status-warn", "status-overdue");
  hero.classList.add(`status-${status.level}`);

  $("status-label").textContent = status.label;
  $("target-label").textContent = `Target: ${thresholds.remind}–${thresholds.overdue} ${cfg.unitPlural}`;
  $("cycle-count").textContent = String(app.currentCount);
  $("cycle-max").textContent = `/ ${thresholds.overdue}`;
  $("gauge-caption").textContent = `${app.currentCount === 1 ? cfg.unitSingular : cfg.unitPlural} since ${cfg.serviceVerb.toLowerCase()}`;

  const offset = GAUGE_CIRCUMFERENCE * (1 - status.progressRatio);
  $("gauge-progress").style.strokeDashoffset = offset.toFixed(2);

  $("milestone-fill").style.width = `${(status.progressRatio * 100).toFixed(1)}%`;
  const remindPct = Math.min(98, (thresholds.remind / thresholds.overdue) * 100);
  const warnPct = Math.min(99, (thresholds.warn / thresholds.overdue) * 100);
  $("marker-remind").style.left = `${remindPct.toFixed(1)}%`;
  $("marker-warn").style.left = `${warnPct.toFixed(1)}%`;
  $("lbl-remind").textContent = `${thresholds.remind} Remind`;
  $("lbl-warn").textContent = `${thresholds.warn} Warn`;
  $("lbl-overdue").textContent = `${thresholds.overdue} Due`;

  $("stat-remaining").textContent =
    status.remainingToOverdue === 0 ? "Due now" : `${status.remainingToOverdue} left`;
  $("lbl-stat-last-run").textContent = cfg.kind === "geyser" ? "Last Heated" : "Last Wash";
  $("lbl-stat-last-service").textContent = cfg.kind === "geyser" ? "Last Flushed" : "Last Descale";
  $("stat-last-wash").textContent = formatRelativeDate(app.lastWashAt) || "Never";
  $("stat-last-descale").textContent = formatRelativeDate(app.lastDescaleAt) || "Not yet";

  // Nudge banner
  const banner = $("nudge-banner");
  const stats = computeHistoryStats(app);
  const isInactiveNudge =
    nudgeDays > 0 && stats.daysSinceLastWash !== null && stats.daysSinceLastWash >= nudgeDays;

  if (status.level === "overdue" || status.level === "warn" || status.level === "remind") {
    banner.hidden = false;
    banner.classList.toggle("is-overdue", status.level === "overdue");
    $("nudge-title").textContent =
      status.level === "overdue"
        ? `${cfg.serviceVerb} Overdue!`
        : status.level === "warn"
          ? `${cfg.serviceVerb} Recommended Soon`
          : `Approaching ${cfg.serviceVerb} Window`;
    $("nudge-text").textContent = status.description;
    $("btn-nudge-action").textContent = cfg.serviceButton;
    $("btn-nudge-action").dataset.nudgeMode = "descale";
  } else if (isInactiveNudge) {
    banner.hidden = false;
    banner.classList.remove("is-overdue");
    $("nudge-title").textContent = `${stats.daysSinceLastWash} days since last ${cfg.runVerb.toLowerCase()}`;
    $("nudge-text").textContent =
      cfg.kind === "geyser"
        ? "Used hot water recently and forgot to log it?"
        : "Did you run a laundry load recently and forget to log it?";
    $("btn-nudge-action").textContent = "+1 Log Now";
    $("btn-nudge-action").dataset.nudgeMode = "log";
  } else {
    banner.hidden = true;
  }

  // Primary Action Card copy
  $("action-title").textContent =
    cfg.kind === "geyser" ? "Log Heating Session" : "Log a Wash";
  $("btn-log-title").textContent = cfg.logCta;
  $("btn-descale-label").textContent = cfg.serviceButton;
  $("btn-undo-wash").disabled = app.currentCount <= 0 && app.washHistory.length === 0;
  $("btn-open-descale").classList.toggle("is-ready", app.currentCount >= thresholds.remind);
  const sessionLabel =
    app.selectedType || (cfg.kind === "geyser" ? "heating session" : "Normal");
  $("log-subtext").textContent =
    cfg.kind === "geyser"
      ? "Choose a timer duration when logging"
      : app.autoStartTimer
        ? `Logs ${sessionLabel} + starts ${formatPresetMinutes(app.selectedPresetMinutes)} timer`
        : `Counts as ${sessionLabel} ${cfg.unitSingular}`;

  renderSessionTypeChips(app, cfg);
}

function checkAllTimerCompletions() {
  ["washer", "geyser"].forEach((id) => {
    const app = state.appliances[id];
    const cfg = getApplianceConfig(id);
    const snap = getTimerSnapshot(app.timer);
    if (snap.status === "completed" && app.timer.status !== "completed") {
      persist(
        updateAppliance(state, id, (cur) => ({
          ...cur,
          timer: { ...cur.timer, status: "completed", remainingSec: 0 }
        }))
      );
      if (state.globalSettings.soundEnabled && chimePlayedForEndAt[id] !== snap.endAt) {
        chimePlayedForEndAt[id] = snap.endAt;
        playCompletionChime();
      }
      const msg =
        cfg.kind === "geyser"
          ? `${app.machineName}: ${snap.label} finished! Switch OFF the geyser.`
          : `${app.machineName}: ${snap.label} finished! Time to unload.`;
      showToast(msg, { durationMs: 6500 });
    }
  });
}

function renderTimerPanel() {
  checkAllTimerCompletions();
  const app = activeApp();
  const cfg = activeConfig();
  const timerCard = $("timer-card");
  if (cfg.kind === "geyser") {
    timerCard.hidden = true;
    renderGeyserTimerPanel();
    return;
  }
  $("geyser-timer-card").hidden = true;
  timerCard.hidden = false;

  $("timer-title").textContent = cfg.timerTitle;
  $("timer-subtitle").textContent = cfg.timerSubtitle;
  $("timer-auto-label").textContent = cfg.autoTimerHint;
  $("toggle-auto-timer").checked = Boolean(app.autoStartTimer);

  const wattage = Number(app.settings.wattage) || 0;
  const kwhHint = $("timer-kwh-hint");
  if (wattage > 0) {
    const mins = app.selectedPresetMinutes || cfg.defaultPresetMinutes;
    const estKwh = ((wattage / 1000) * (mins / 60)).toFixed(2);
    kwhHint.hidden = false;
    kwhHint.textContent = `At ${wattage}W: ${formatPresetMinutes(mins)} uses ~${estKwh} kWh`;
  } else {
    kwhHint.hidden = true;
  }

  const snap = getTimerSnapshot(app.timer);
  const hero = $("hero-card");
  hero.classList.toggle("is-washing", snap.status === "running");

  const activePanel = $("timer-active-panel");
  const pickerPanel = $("timer-picker-panel");

  if (snap.status === "idle") {
    activePanel.hidden = true;
    pickerPanel.hidden = false;
    renderTimerPresets();
    return;
  }

  activePanel.hidden = false;
  pickerPanel.hidden = true;
  $("timer-countdown").textContent = formatDurationClock(snap.remainingSec);
  $("timer-progress-fill").style.width = `${snap.progressPct.toFixed(1)}%`;

  if (snap.status === "running") {
    const endStr = new Date(snap.endAt).toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit"
    });
    $("timer-meta").textContent = `${snap.label} · ${cfg.kind === "geyser" ? "Turn off" : "Finishes"} at ${endStr}`;
    $("timer-badge").textContent = cfg.kind === "geyser" ? "Heating" : "Running";
    $("btn-timer-pause").textContent = "Pause";
    $("btn-timer-pause").hidden = false;
    $("btn-timer-plus5").hidden = false;
    $("btn-timer-stop").textContent = "Stop";
  } else if (snap.status === "paused") {
    $("timer-meta").textContent = `${snap.label} · Paused`;
    $("timer-badge").textContent = "Paused";
    $("btn-timer-pause").textContent = "Resume";
    $("btn-timer-pause").hidden = false;
    $("btn-timer-plus5").hidden = false;
    $("btn-timer-stop").textContent = "Stop";
  } else if (snap.status === "completed") {
    $("timer-meta").textContent =
      cfg.kind === "geyser" ? `${snap.label} · Switch off geyser!` : `${snap.label} · Wash complete!`;
    $("timer-badge").textContent = "Done!";
    $("btn-timer-pause").hidden = true;
    $("btn-timer-plus5").hidden = true;
    $("btn-timer-stop").textContent = "Dismiss";
  }
}

function renderGeyserTimerPanel() {
  const timer = state.appliances.geyser.timer;
  const snap = getTimerSnapshot(timer);
  const card = $("geyser-timer-card");
  card.hidden = snap.status === "idle";
  $("hero-card").classList.toggle("is-washing", snap.status === "running");
  if (card.hidden) return;

  $("geyser-timer-countdown").textContent = formatDurationClock(snap.remainingSec);
  $("geyser-timer-progress-fill").style.width = `${snap.progressPct.toFixed(1)}%`;

  if (snap.status === "running") {
    const endStr = new Date(snap.endAt).toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit"
    });
    $("geyser-timer-meta").textContent = `${snap.label} · Switch off at ${endStr}`;
    $("geyser-timer-badge").textContent = "Heating";
    $("btn-geyser-timer-pause").textContent = "Pause";
    $("btn-geyser-timer-pause").hidden = false;
    $("btn-geyser-timer-plus5").hidden = false;
    $("btn-geyser-timer-stop").textContent = "Stop";
  } else if (snap.status === "paused") {
    $("geyser-timer-meta").textContent = `${snap.label} · Paused`;
    $("geyser-timer-badge").textContent = "Paused";
    $("btn-geyser-timer-pause").textContent = "Resume";
    $("btn-geyser-timer-pause").hidden = false;
    $("btn-geyser-timer-plus5").hidden = false;
    $("btn-geyser-timer-stop").textContent = "Stop";
  } else if (snap.status === "completed") {
    $("geyser-timer-meta").textContent = `${snap.label} · Switch off geyser!`;
    $("geyser-timer-badge").textContent = "Done!";
    $("btn-geyser-timer-pause").hidden = true;
    $("btn-geyser-timer-plus5").hidden = true;
    $("btn-geyser-timer-stop").textContent = "Dismiss";
  }
}

function renderTimerPresets() {
  const app = activeApp();
  const cfg = activeConfig();
  const container = $("timer-presets");
  container.innerHTML = "";

  app.settings.presets.forEach((preset) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "timer-preset-btn";
    if (!showCustomTimerBox && app.selectedPresetMinutes === preset.minutes) {
      btn.classList.add("selected");
    }
    const timeText = formatPresetMinutes(preset.minutes);
    btn.textContent = preset.label ? `${timeText} · ${preset.label}` : timeText;

    btn.addEventListener("click", () => {
      showCustomTimerBox = false;
      $("custom-timer-box").hidden = true;
      const timerLabel = preset.label
        ? `${preset.label} (${timeText})`
        : `${timeText} ${cfg.runVerb}`;
      persist(
        updateAppliance(state, app.id, (cur) => ({
          ...cur,
          selectedPresetMinutes: preset.minutes,
          timer: startTimerState({ minutes: preset.minutes, label: timerLabel })
        }))
      );
      renderAll();
      startTimerLoop();
      maybeStartAppleTimer(preset.minutes, app.id);
    });
    container.appendChild(btn);
  });

  const customBtn = document.createElement("button");
  customBtn.type = "button";
  customBtn.className = "timer-preset-btn is-custom-toggle";
  if (showCustomTimerBox) customBtn.classList.add("selected");
  customBtn.textContent = "Custom…";
  customBtn.addEventListener("click", () => {
    showCustomTimerBox = !showCustomTimerBox;
    $("custom-timer-box").hidden = !showCustomTimerBox;
    renderTimerPresets();
  });
  container.appendChild(customBtn);
}

function toDateInputValue(timestamp = Date.now()) {
  const d = new Date(timestamp);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function parseDateInputToTimestamp(dateStr) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return Date.now();
  const [y, m, d] = dateStr.split("-").map((n) => Number.parseInt(n, 10));
  const now = new Date();
  return new Date(y, m - 1, d, now.getHours(), now.getMinutes(), now.getSeconds()).getTime();
}

function setCareCostMode(isFree) {
  careFormIsFree = Boolean(isFree);
  $("btn-cost-free").classList.toggle("active", careFormIsFree);
  $("btn-cost-paid").classList.toggle("active", !careFormIsFree);
  $("care-amount-wrap").hidden = careFormIsFree;
}

function resetCareForm() {
  editingCareId = null;
  careManualCategory = false;
  careManualCost = false;
  const cfg = activeConfig();
  $("care-form-title").textContent = `Add ${cfg.shortLabel} Note`;
  $("btn-save-care-note").textContent = "Save Care Note";
  $("btn-cancel-care-edit").hidden = true;
  $("care-note-input").value = "";
  $("care-note-input").placeholder =
    cfg.kind === "geyser"
      ? "e.g. Replaced heating element $25, or Flushed geyser tank free"
      : "e.g. Replaced inlet valve paid $35, or Deep cleaned drum free under warranty";
  $("care-date-input").value = toDateInputValue();
  $("care-category-input").value = "deep_clean";
  $("care-cost-input").value = "";
  $("care-detect-pill").textContent = "Auto-detect";
  setCareCostMode(true);
}

function renderCareView() {
  const app = activeApp();
  const cfg = activeConfig();
  const currency = state.globalSettings.currency || "USD";
  const curMeta = CURRENCIES[currency] || CURRENCIES.USD;
  $("care-currency-symbol").textContent = curMeta.symbol.trim();
  if (!$("care-date-input").value) {
    $("care-date-input").value = toDateInputValue();
  }
  if (!editingCareId) {
    $("care-form-title").textContent = `Add ${app.machineName} Note`;
    $("care-note-input").placeholder =
      cfg.kind === "geyser"
        ? "e.g. Replaced heating element $25, or Flushed geyser tank free"
        : "e.g. Replaced inlet valve paid $35, or Deep cleaned drum free under warranty";
  }

  $("btn-care-scope-one").textContent = app.machineName;
  $("btn-care-scope-one").classList.toggle("active", careScope === "one");
  $("btn-care-scope-all").classList.toggle("active", careScope === "all");

  const combinedLogs = [
    ...(state.appliances.washer.careLogs || []).map((l) => ({
      ...l,
      _appName: state.appliances.washer.machineName
    })),
    ...(state.appliances.geyser.careLogs || []).map((l) => ({
      ...l,
      _appName: state.appliances.geyser.machineName
    }))
  ].sort((a, b) => b.timestamp - a.timestamp);

  const insightsTarget =
    careScope === "all"
      ? {
          kind: "washer",
          careLogs: combinedLogs,
          totalLifetimeWashes:
            state.appliances.washer.totalLifetimeWashes + state.appliances.geyser.totalLifetimeWashes
        }
      : app;

  const insights = buildCareInsights(insightsTarget, {
    currency,
    kind: careScope === "all" ? "washer" : cfg.kind
  });

  $("care-kpi-spent").textContent = formatMoney(insights.totalSpent, currency);
  $("care-kpi-free").textContent = `${insights.freeCount} item${insights.freeCount === 1 ? "" : "s"}`;
  $("lbl-care-per-run").textContent =
    careScope === "all"
      ? "Cost / Run"
      : cfg.kind === "geyser"
        ? "Cost / Heat"
        : "Cost / Wash";
  $("care-kpi-per-wash").textContent =
    insights.costPerWash !== null ? formatMoney(insights.costPerWash, currency) : "—";

  const summaryBox = $("care-summary-box");
  summaryBox.innerHTML = "";
  insights.summaryLines.forEach((line) => {
    const p = document.createElement("p");
    p.textContent = line;
    summaryBox.appendChild(p);
  });

  const stacked = $("care-spend-stacked");
  const breakdown = $("care-category-breakdown");
  stacked.innerHTML = "";
  breakdown.innerHTML = "";

  if (insights.totalSpent > 0) {
    stacked.hidden = false;
    insights.byCategory
      .filter((b) => b.totalSpent > 0)
      .forEach((b) => {
        const seg = document.createElement("div");
        seg.className = "care-stacked-seg";
        seg.style.width = `${Math.max(4, b.sharePct)}%`;
        seg.style.backgroundColor = b.color;
        seg.title = `${b.label}: ${formatMoney(b.totalSpent, currency)}`;
        stacked.appendChild(seg);
      });
  } else {
    stacked.hidden = true;
  }

  insights.byCategory.forEach((b) => {
    const row = document.createElement("div");
    row.className = "care-cat-row";

    const head = document.createElement("div");
    head.className = "care-cat-head";

    const name = document.createElement("span");
    name.className = "care-cat-name";
    const dot = document.createElement("span");
    dot.className = "care-cat-dot";
    dot.style.backgroundColor = b.color;
    const labelText = document.createElement("span");
    labelText.textContent = `${b.label} (${b.count})`;
    name.appendChild(dot);
    name.appendChild(labelText);

    const val = document.createElement("span");
    val.textContent =
      b.totalSpent > 0
        ? `${formatMoney(b.totalSpent, currency)} · ${b.sharePct}%`
        : "Free";

    head.appendChild(name);
    head.appendChild(val);

    const track = document.createElement("div");
    track.className = "care-cat-bar-track";
    const fill = document.createElement("div");
    fill.className = "care-cat-bar-fill";
    fill.style.backgroundColor = b.color;
    fill.style.width = `${b.totalSpent > 0 ? Math.max(6, b.sharePct) : 100}%`;
    if (b.totalSpent === 0) fill.style.opacity = "0.28";
    track.appendChild(fill);

    row.appendChild(head);
    row.appendChild(track);
    breakdown.appendChild(row);
  });

  // Machine Health Checklist (always shows active appliance's routine checks)
  const appChecklistInsights = buildCareInsights(app, { currency, kind: cfg.kind });
  const checklist = $("care-checklist-list");
  checklist.innerHTML = "";
  appChecklistInsights.routineStatus.forEach((item) => {
    const row = document.createElement("div");
    row.className = "timeline-item";

    const main = document.createElement("div");
    main.className = "timeline-main";

    const title = document.createElement("div");
    title.className = "timeline-title";
    title.textContent = item.title;

    const pill = document.createElement("span");
    pill.className = `pill ${item.isDue ? "pill-due" : "pill-free"}`;
    pill.textContent = item.isDue ? "Due" : "Good";
    title.appendChild(pill);

    const sub = document.createElement("div");
    sub.className = "timeline-sub";
    sub.textContent =
      item.daysAgo === null
        ? `Recommended every ${item.intervalDays}d · Not logged yet`
        : `Done ${item.daysAgo === 0 ? "today" : `${item.daysAgo}d ago`} (every ${item.intervalDays}d)`;

    main.appendChild(title);
    main.appendChild(sub);

    const doneBtn = document.createElement("button");
    doneBtn.type = "button";
    doneBtn.className = "btn-chip";
    doneBtn.textContent = "Done Free";
    doneBtn.addEventListener("click", () => {
      persist(
        addCareLog(state, {
          category: "deep_clean",
          title: item.title,
          note: item.noteTemplate,
          isFree: true,
          cost: 0,
          tags: ["DIY", "Free"]
        })
      );
      renderAll();
      showToast(`${item.title} logged!`);
    });

    row.appendChild(main);
    row.appendChild(doneBtn);
    checklist.appendChild(row);
  });

  // Filterable Maintenance Timeline for active appliance
  const logs = app.careLogs || [];
  const query = careSearch.trim().toLowerCase();
  const filtered = logs.filter((entry) => {
    if (careFilter === "paid" && entry.isFree) return false;
    if (careFilter === "free" && !entry.isFree) return false;
    if (
      ["deep_clean", "part", "repair", "supplies", "other"].includes(careFilter) &&
      entry.category !== careFilter
    ) {
      return false;
    }
    if (query) {
      const catLabel = getCategoryMeta(entry.category).label.toLowerCase();
      const hay = `${entry.title} ${entry.note} ${catLabel} ${(entry.tags || []).join(" ")}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  $("care-timeline-count").textContent = `${filtered.length} note${filtered.length === 1 ? "" : "s"}`;
  const timeline = $("care-timeline-list");
  timeline.innerHTML = "";

  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.className = "timeline-empty";
    empty.textContent =
      logs.length === 0
        ? `No care notes yet for ${app.machineName}. Log cleans, parts, or repair bills above.`
        : "No notes match that filter or search.";
    timeline.appendChild(empty);
  } else {
    filtered.forEach((entry) => {
      const cat = getCategoryMeta(entry.category);
      const row = document.createElement("div");
      row.className = "timeline-item";

      const main = document.createElement("div");
      main.className = "timeline-main";

      const title = document.createElement("div");
      title.className = "timeline-title";

      const dot = document.createElement("span");
      dot.className = "care-cat-dot";
      dot.style.backgroundColor = cat.color;
      title.appendChild(dot);

      const catText = document.createElement("span");
      catText.textContent = cat.label;
      title.appendChild(catText);

      const costPill = document.createElement("span");
      costPill.className = `pill ${entry.isFree ? "pill-free" : "pill-paid"}`;
      costPill.textContent = entry.isFree ? "FREE" : formatMoney(entry.cost, currency);
      title.appendChild(costPill);

      const sub = document.createElement("div");
      sub.className = "timeline-sub";
      const dateLabel = new Date(entry.timestamp).toLocaleDateString([], {
        year: "numeric",
        month: "short",
        day: "numeric"
      });
      sub.textContent =
        typeof entry.cyclesAtEvent === "number"
          ? `${dateLabel} · @ ${entry.cyclesAtEvent} ${cfg.unitPlural}`
          : dateLabel;

      const noteBody = document.createElement("div");
      noteBody.className = "care-note-text";
      noteBody.textContent = entry.note || entry.title;

      main.appendChild(title);
      main.appendChild(sub);
      main.appendChild(noteBody);

      const actions = document.createElement("div");
      actions.className = "timeline-actions";

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn-edit-item";
      editBtn.textContent = "Edit";
      editBtn.addEventListener("click", () => {
        editingCareId = entry.id;
        careManualCategory = true;
        careManualCost = true;
        $("care-form-title").textContent = "Edit Care Note";
        $("btn-save-care-note").textContent = "Update Note";
        $("btn-cancel-care-edit").hidden = false;
        $("care-note-input").value = entry.note || entry.title;
        $("care-date-input").value = toDateInputValue(entry.timestamp);
        $("care-category-input").value = entry.category;
        $("care-cost-input").value = entry.isFree ? "" : String(entry.cost);
        $("care-detect-pill").textContent = "Editing";
        setCareCostMode(entry.isFree);
        $("care-note-input").focus();
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn-delete-item";
      delBtn.setAttribute("aria-label", "Delete care note");
      delBtn.textContent = "×";
      delBtn.addEventListener("click", () => {
        if (editingCareId === entry.id) resetCareForm();
        persist(deleteCareLog(state, entry.id));
        renderAll();
        showToast("Care note removed");
      });

      actions.appendChild(editBtn);
      actions.appendChild(delBtn);

      row.appendChild(main);
      row.appendChild(actions);
      timeline.appendChild(row);
    });
  }
}

function renderHistoryView() {
  const app = activeApp();
  const cfg = activeConfig();
  const stats = computeHistoryStats(app);

  $("lbl-kpi-total-runs").textContent =
    cfg.kind === "geyser" ? "Total Sessions" : "Total Washes";
  $("lbl-kpi-total-services").textContent =
    cfg.kind === "geyser" ? "Flushes Done" : "Descales Done";
  $("lbl-kpi-avg-service").textContent =
    cfg.kind === "geyser" ? "Avg / Flush" : "Avg / Descale";
  $("lbl-kpi-days-since").textContent =
    cfg.kind === "geyser" ? "Days Since Heat" : "Days Since Wash";

  $("history-service-title").textContent =
    cfg.kind === "geyser" ? "Flush & Descale History" : "Descale History";
  $("history-runs-title").textContent =
    cfg.kind === "geyser" ? "Recent Heating Sessions" : "Recent Wash Cycles";
  $("btn-history-descale").textContent =
    cfg.kind === "geyser" ? "+ Record Flush" : "+ Record Descale";

  $("kpi-total-washes").textContent = String(stats.totalLifetimeWashes);
  $("kpi-total-descales").textContent = String(stats.totalDescales);
  $("kpi-avg-cycles").textContent =
    stats.avgPerDescale !== null ? String(stats.avgPerDescale) : "—";
  $("kpi-days-since").textContent =
    stats.daysSinceLastWash !== null ? `${stats.daysSinceLastWash}d` : "—";

  const kwhCard = $("history-kwh-callout");
  if (stats.estimatedKwh !== null) {
    kwhCard.hidden = false;
    $("history-kwh-value").textContent = `~${stats.estimatedKwh} kWh`;
  } else {
    kwhCard.hidden = true;
  }

  const descaleList = $("descale-history-list");
  descaleList.innerHTML = "";
  if (app.descaleHistory.length === 0) {
    const empty = document.createElement("div");
    empty.className = "timeline-empty";
    empty.textContent = `No ${cfg.serviceVerb.toLowerCase()} events recorded yet.`;
    descaleList.appendChild(empty);
  } else {
    app.descaleHistory.forEach((entry) => {
      const row = document.createElement("div");
      row.className = "timeline-item";

      const main = document.createElement("div");
      main.className = "timeline-main";

      const title = document.createElement("div");
      title.className = "timeline-title";
      const unitWord = entry.cyclesAtDescale === 1 ? cfg.unitSingular : cfg.unitPlural;
      title.textContent = `${cfg.servicePast} after ${entry.cyclesAtDescale} ${unitWord}`;

      const badge = document.createElement("span");
      badge.className = `pill ${entry.wasOverdue ? "pill-subtle" : "pill-accent"}`;
      badge.textContent = entry.wasOverdue ? "Overdue" : "On time";
      title.appendChild(badge);

      const sub = document.createElement("div");
      sub.className = "timeline-sub";
      sub.textContent = entry.note
        ? `${formatFullTimestamp(entry.timestamp)} · ${entry.note}`
        : formatFullTimestamp(entry.timestamp);

      main.appendChild(title);
      main.appendChild(sub);
      row.appendChild(main);
      descaleList.appendChild(row);
    });
  }

  const washList = $("wash-history-list");
  washList.innerHTML = "";
  $("wash-history-count").textContent = `${app.washHistory.length} logged`;

  if (app.washHistory.length === 0) {
    const empty = document.createElement("div");
    empty.className = "timeline-empty";
    empty.textContent = `No ${cfg.unitPlural} logged yet.`;
    washList.appendChild(empty);
  } else {
    app.washHistory.slice(0, 60).forEach((entry, idx) => {
      const row = document.createElement("div");
      row.className = "timeline-item";

      const main = document.createElement("div");
      main.className = "timeline-main";

      const title = document.createElement("div");
      title.className = "timeline-title";
      title.textContent =
        cfg.kind === "geyser" ? "Heating Session" : `${entry.type} ${cfg.runVerb}`;

      if (typeof entry.durationMinutes === "number") {
        const durBadge = document.createElement("span");
        durBadge.className = "pill pill-subtle";
        durBadge.textContent = formatPresetMinutes(entry.durationMinutes);
        title.appendChild(durBadge);
      }

      if (idx === 0) {
        const latest = document.createElement("span");
        latest.className = "pill pill-accent";
        latest.textContent = "Latest";
        title.appendChild(latest);
      }

      const sub = document.createElement("div");
      sub.className = "timeline-sub";
      sub.textContent = formatFullTimestamp(entry.timestamp);

      main.appendChild(title);
      main.appendChild(sub);

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn-delete-item";
      delBtn.setAttribute("aria-label", "Remove entry");
      delBtn.textContent = "×";
      delBtn.addEventListener("click", () => {
        persist(deleteWashEntry(state, entry.id));
        renderAll();
        showToast("Entry removed");
      });

      row.appendChild(main);
      row.appendChild(delBtn);
      washList.appendChild(row);
    });
  }
}

function getLiveOrDeployedBaseUrl() {
  const { protocol, hostname, origin, pathname } = window.location;
  if (protocol.startsWith("http") && hostname !== "localhost" && hostname !== "127.0.0.1") {
    return `${origin}${pathname}`;
  }
  return DEFAULT_FALLBACK_URL;
}

function renderShortcutBuilder() {
  const app = activeApp();
  const cfg = activeConfig();
  $("sc-appliance-pill").textContent = app.machineName;
  $("lbl-sc-type").textContent = cfg.kind === "geyser" ? "Heating Mode" : "Wash Type";

  const select = $("sc-type");
  const prevVal = select.value;
  select.innerHTML = "";
  cfg.sessionTypes.forEach((t) => {
    const opt = document.createElement("option");
    opt.value = t;
    opt.textContent = t;
    select.appendChild(opt);
  });
  select.value = cfg.sessionTypes.includes(prevVal) ? prevVal : cfg.defaultType;

  const timerMinutes = Number.parseInt($("sc-timer").value, 10) || 0;
  const url = buildShortcutUrl(getLiveOrDeployedBaseUrl(), {
    appliance: app.id,
    type: select.value,
    timerMinutes
  });
  $("shortcut-url-output").textContent = url;
}

function renderSettingsView() {
  const app = activeApp();
  const cfg = activeConfig();

  $("settings-machine-title").textContent = `${cfg.shortLabel} & Thresholds`;
  $("lbl-set-machine-name").textContent = `${cfg.shortLabel} Name`;
  $("set-machine-name").value = app.machineName;
  $("set-machine-name").placeholder = cfg.defaultName;
  $("set-remind").value = app.settings.thresholds.remind;
  $("set-warn").value = app.settings.thresholds.warn;
  $("set-overdue").value = app.settings.thresholds.overdue;
  $("set-nudge-days").value = app.settings.nudgeDays;
  $("set-wattage").value = app.settings.wattage;

  $("set-theme").value = state.globalSettings.theme;
  $("set-currency").value = state.globalSettings.currency || "USD";
  $("set-sound").checked = Boolean(state.globalSettings.soundEnabled);
  $("set-manual-count").value = app.currentCount;

  const list = $("settings-presets-list");
  list.innerHTML = "";
  app.settings.presets.forEach((preset) => {
    const tag = document.createElement("span");
    tag.className = "preset-tag";

    const label = document.createElement("span");
    const dur = formatPresetMinutes(preset.minutes);
    label.textContent = preset.label ? `${dur} · ${preset.label}` : dur;
    tag.appendChild(label);

    if (app.settings.presets.length > 1) {
      const rm = document.createElement("button");
      rm.type = "button";
      rm.setAttribute("aria-label", `Remove ${dur} preset`);
      rm.textContent = "×";
      rm.addEventListener("click", () => {
        persist(removePreset(state, preset.id));
        renderAll();
      });
      tag.appendChild(rm);
    }
    list.appendChild(tag);
  });
}

function renderAll() {
  applyTheme();
  renderApplianceSwitcher();
  renderHeroAndStatus();
  renderTimerPanel();
  if (currentView === "care") renderCareView();
  if (currentView === "history") renderHistoryView();
  if (currentView === "shortcuts") renderShortcutBuilder();
  if (currentView === "settings") renderSettingsView();
}

function hasAnyRunningTimer() {
  return ["washer", "geyser"].some(
    (id) => getTimerSnapshot(state.appliances[id].timer).status === "running"
  );
}

function startTimerLoop() {
  if (timerIntervalId !== null) return;
  if (!hasAnyRunningTimer()) return;

  timerIntervalId = setInterval(() => {
    renderApplianceSwitcher();
    renderTimerPanel();
    if (!hasAnyRunningTimer()) {
      clearInterval(timerIntervalId);
      timerIntervalId = null;
    }
  }, 1000);
}

function handleLogWash({
  applianceId = state.activeAppliance,
  type,
  timerMinutes = null,
  source = "tap"
} = {}) {
  let working = switchAppliance(state, applianceId);
  const appBefore = getActiveAppliance(working, applianceId);
  const cfg = getApplianceConfig(applianceId);
  const chosenType = type || appBefore.selectedType || cfg.defaultType;
  const activeTimerMins =
    timerMinutes && timerMinutes > 0
      ? timerMinutes
      : cfg.kind === "washer" && appBefore.autoStartTimer
        ? appBefore.selectedPresetMinutes || cfg.defaultPresetMinutes
        : null;

  let next = logWashCycle(working, {
    applianceId,
    type: chosenType,
    durationMinutes: activeTimerMins
  });

  if (activeTimerMins && activeTimerMins > 0) {
    next = updateAppliance(next, applianceId, (cur) => ({
      ...cur,
      selectedPresetMinutes: activeTimerMins,
      timer: startTimerState({
        minutes: activeTimerMins,
        label: `${chosenType} (${formatPresetMinutes(activeTimerMins)})`
      })
    }));
  }

  persist(next);
  renderAll();
  startTimerLoop();
  if (applianceId === "washer" && source !== "shortcut") {
    maybeStartAppleTimer(activeTimerMins, applianceId);
  }

  const updatedApp = getActiveAppliance(state, applianceId);
  const prefix = source === "shortcut" ? "Shortcut logged" : updatedApp.machineName;
  showToast(`${prefix}: #${updatedApp.currentCount} (${chosenType})`, {
    undoAction: () => {
      persist(undoLastWash(state, applianceId));
      renderAll();
      showToast("Last entry undone");
    }
  });
}

function readCustomMinutesInput() {
  const hours = Math.max(0, Number.parseInt($("custom-hours").value, 10) || 0);
  const mins = Math.max(0, Number.parseInt($("custom-minutes").value, 10) || 0);
  const total = Math.min(720, hours * 60 + mins);
  return total > 0 ? total : activeConfig().defaultPresetMinutes;
}

function handleIncomingUrlActions() {
  const parsed = parseShortcutParams(window.location.search);
  if (parsed.action !== "log") return;

  const cleanUrl = `${window.location.pathname}${window.location.hash || ""}`;
  window.history.replaceState({}, document.title, cleanUrl);

  const targetApp = getActiveAppliance(state, parsed.appliance);
  handleLogWash({
    applianceId: parsed.appliance,
    type: parsed.type || targetApp.selectedType,
    timerMinutes: parsed.timerMinutes,
    source: "shortcut"
  });
}

function bindEvents() {
  $("washer-native-alarm-option").hidden = !isAppleMobileDevice();
  $("geyser-native-alarm-option").hidden = !isAppleMobileDevice();

  // Appliance switcher
  ["washer", "geyser"].forEach((id) => {
    $(`switch-${id}`).addEventListener("click", () => {
      if (state.activeAppliance === id) return;
      showCustomTimerBox = false;
      $("custom-timer-box").hidden = true;
      resetCareForm();
      persist(switchAppliance(state, id));
      renderAll();
    });
  });

  // Navigation
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.view));
  });

  // Quick theme cycle button in header
  $("btn-theme-toggle").addEventListener("click", () => {
    const order = ["system", "light", "dark"];
    const nextTheme = order[(order.indexOf(state.globalSettings.theme) + 1) % order.length];
    persist(updateSettings(state, { theme: nextTheme }));
    renderAll();
    const labels = { system: "Auto theme", light: "Light mode", dark: "Dark mode" };
    showToast(labels[nextTheme]);
  });

  const openGeyserTimerPrompt = () => {
    const input = $("geyser-timer-minutes");
    input.value = "";
    $("geyser-native-alarm").checked = true;
    $("modal-geyser-timer").hidden = false;
    input.focus();
  };

  const logCurrentAppliance = () => {
    if (state.activeAppliance === "geyser") {
      openGeyserTimerPrompt();
      return;
    }
    handleLogWash({ applianceId: state.activeAppliance, type: activeApp().selectedType });
  };

  // Primary Log button
  $("btn-log-wash").addEventListener("click", logCurrentAppliance);
  $("btn-cancel-geyser-timer").addEventListener("click", () => {
    $("modal-geyser-timer").hidden = true;
  });
  $("btn-confirm-geyser-timer").addEventListener("click", () => {
    const input = $("geyser-timer-minutes");
    if (!input.reportValidity()) return;

    const minutes = Number(input.value);
    $("modal-geyser-timer").hidden = true;
    handleLogWash({
      applianceId: "geyser",
      type: state.appliances.geyser.selectedType,
      timerMinutes: minutes
    });
    maybeStartAppleTimer(minutes, "geyser");
  });

  // Undo last
  $("btn-undo-wash").addEventListener("click", () => {
    persist(undoLastWash(state));
    renderAll();
    showToast("Last entry removed");
  });

  // Nudge banner action
  const openDescaleModal = () => {
    const app = activeApp();
    const cfg = activeConfig();
    $("descale-note-input").value = "";
    $("descale-log-care").checked = true;
    $("descale-cost-input").value = "0";
    $("descale-cost-wrap").hidden = false;
    $("modal-descale-title").textContent = `Record ${cfg.serviceVerb} & Reset?`;
    $("modal-descale-desc").innerHTML = `This will save your current <strong>${app.machineName}</strong> run (<strong>${app.currentCount} ${cfg.unitPlural}</strong>) into history and reset the counter back to <strong>0</strong>.`;
    $("modal-descale").hidden = false;
  };

  $("btn-nudge-action").addEventListener("click", (e) => {
    if (e.currentTarget.dataset.nudgeMode === "log") {
      logCurrentAppliance();
    } else {
      openDescaleModal();
    }
  });

  $("descale-log-care").addEventListener("change", (e) => {
    $("descale-cost-wrap").hidden = !e.target.checked;
  });
  $("btn-open-descale").addEventListener("click", openDescaleModal);
  $("btn-history-descale").addEventListener("click", openDescaleModal);
  $("btn-cancel-descale").addEventListener("click", () => {
    $("modal-descale").hidden = true;
  });
  $("btn-confirm-descale").addEventListener("click", () => {
    const cfg = activeConfig();
    const note = $("descale-note-input").value;
    const logToCare = $("descale-log-care").checked;
    const costVal = Number.parseFloat($("descale-cost-input").value) || 0;
    persist(
      recordDescale(state, {
        note,
        logToCare,
        isFree: costVal <= 0,
        cost: costVal > 0 ? costVal : 0
      })
    );
    $("modal-descale").hidden = true;
    renderAll();
    showToast(`${cfg.servicePast}! Counter reset to 0.`);
  });

  // Timer controls
  $("toggle-auto-timer").addEventListener("change", (e) => {
    persist(
      updateAppliance(state, state.activeAppliance, (cur) => ({
        ...cur,
        autoStartTimer: e.target.checked
      }))
    );
    renderHeroAndStatus();
  });

  $("btn-start-custom-timer").addEventListener("click", () => {
    const mins = readCustomMinutesInput();
    const labelInput = $("custom-label").value.trim();
    const label = labelInput || `${formatPresetMinutes(mins)} Custom`;
    showCustomTimerBox = false;
    $("custom-timer-box").hidden = true;
    persist(
      updateAppliance(state, state.activeAppliance, (cur) => ({
        ...cur,
        selectedPresetMinutes: mins,
        timer: startTimerState({ minutes: mins, label })
      }))
    );
    renderAll();
    startTimerLoop();
    maybeStartAppleTimer(mins, state.activeAppliance);
  });

  $("btn-save-custom-preset").addEventListener("click", () => {
    const mins = readCustomMinutesInput();
    const label = $("custom-label").value.trim();
    persist(addCustomPreset(state, { minutes: mins, label }));
    $("custom-label").value = "";
    showCustomTimerBox = false;
    $("custom-timer-box").hidden = true;
    renderAll();
    showToast(`Saved ${formatPresetMinutes(mins)} preset`);
  });

  $("btn-timer-pause").addEventListener("click", () => {
    const app = activeApp();
    const snap = getTimerSnapshot(app.timer);
    if (snap.status === "running") {
      persist(
        updateAppliance(state, app.id, (cur) => ({
          ...cur,
          timer: pauseTimerState(cur.timer)
        }))
      );
      if (!hasAnyRunningTimer() && timerIntervalId !== null) {
        clearInterval(timerIntervalId);
        timerIntervalId = null;
      }
    } else if (snap.status === "paused") {
      persist(
        updateAppliance(state, app.id, (cur) => ({
          ...cur,
          timer: resumeTimerState(cur.timer)
        }))
      );
      startTimerLoop();
    }
    renderApplianceSwitcher();
    renderTimerPanel();
    renderHeroAndStatus();
  });

  $("btn-timer-plus5").addEventListener("click", () => {
    persist(
      updateAppliance(state, state.activeAppliance, (cur) => ({
        ...cur,
        timer: extendTimerState(cur.timer, 5)
      }))
    );
    renderTimerPanel();
  });

  $("btn-timer-stop").addEventListener("click", () => {
    persist(
      updateAppliance(state, state.activeAppliance, (cur) => ({
        ...cur,
        timer: stopTimerState()
      }))
    );
    if (!hasAnyRunningTimer() && timerIntervalId !== null) {
      clearInterval(timerIntervalId);
      timerIntervalId = null;
    }
    renderApplianceSwitcher();
    renderTimerPanel();
    renderHeroAndStatus();
  });

  $("btn-geyser-timer-pause").addEventListener("click", () => {
    const timer = state.appliances.geyser.timer;
    const snap = getTimerSnapshot(timer);
    if (snap.status === "running") {
      persist(
        updateAppliance(state, "geyser", (cur) => ({
          ...cur,
          timer: pauseTimerState(cur.timer)
        }))
      );
      if (!hasAnyRunningTimer() && timerIntervalId !== null) {
        clearInterval(timerIntervalId);
        timerIntervalId = null;
      }
    } else if (snap.status === "paused") {
      persist(
        updateAppliance(state, "geyser", (cur) => ({
          ...cur,
          timer: resumeTimerState(cur.timer)
        }))
      );
      startTimerLoop();
    }
    renderApplianceSwitcher();
    renderTimerPanel();
    renderHeroAndStatus();
  });

  $("btn-geyser-timer-plus5").addEventListener("click", () => {
    persist(
      updateAppliance(state, "geyser", (cur) => ({
        ...cur,
        timer: extendTimerState(cur.timer, 5)
      }))
    );
    renderTimerPanel();
  });

  $("btn-geyser-timer-stop").addEventListener("click", () => {
    persist(
      updateAppliance(state, "geyser", (cur) => ({
        ...cur,
        timer: stopTimerState()
      }))
    );
    if (!hasAnyRunningTimer() && timerIntervalId !== null) {
      clearInterval(timerIntervalId);
      timerIntervalId = null;
    }
    renderApplianceSwitcher();
    renderTimerPanel();
    renderHeroAndStatus();
  });

  // Care Log view events
  $("btn-care-scope-one").addEventListener("click", () => {
    careScope = "one";
    renderCareView();
  });
  $("btn-care-scope-all").addEventListener("click", () => {
    careScope = "all";
    renderCareView();
  });

  $("care-note-input").addEventListener("input", (e) => {
    if (editingCareId) return;
    const parsed = analyzeCareNote(e.target.value);
    const catMeta = getCategoryMeta(parsed.category);
    const currency = state.globalSettings.currency || "USD";

    if (!careManualCategory) {
      $("care-category-input").value = parsed.category;
    }
    if (!careManualCost) {
      setCareCostMode(parsed.isFree);
      $("care-cost-input").value = parsed.isFree ? "" : String(parsed.amount);
    }

    $("care-detect-pill").textContent = e.target.value.trim()
      ? `${catMeta.label} · ${parsed.isFree ? "Free" : formatMoney(parsed.amount, currency)}`
      : "Auto-detect";
  });

  $("care-category-input").addEventListener("change", () => {
    careManualCategory = true;
  });

  $("btn-cost-free").addEventListener("click", () => {
    careManualCost = true;
    setCareCostMode(true);
  });

  $("btn-cost-paid").addEventListener("click", () => {
    careManualCost = true;
    setCareCostMode(false);
    $("care-cost-input").focus();
  });

  $("care-cost-input").addEventListener("input", () => {
    careManualCost = true;
  });

  $("btn-cancel-care-edit").addEventListener("click", resetCareForm);

  $("btn-save-care-note").addEventListener("click", () => {
    const rawNote = $("care-note-input").value.trim();
    if (!rawNote) {
      showToast("Please write a short note first");
      $("care-note-input").focus();
      return;
    }
    const analyzed = analyzeCareNote(rawNote);
    const category = $("care-category-input").value;
    const timestamp = parseDateInputToTimestamp($("care-date-input").value);
    const parsedAmount = Number.parseFloat($("care-cost-input").value) || 0;
    const isFree = careFormIsFree || parsedAmount <= 0;

    if (editingCareId) {
      persist(
        updateCareLog(state, editingCareId, {
          timestamp,
          category,
          title: rawNote.slice(0, 50),
          note: rawNote,
          isFree,
          cost: isFree ? 0 : parsedAmount,
          tags: analyzed.tags
        })
      );
      resetCareForm();
      renderAll();
      showToast("Care note updated!");
    } else {
      persist(
        addCareLog(state, {
          timestamp,
          category,
          title: rawNote.slice(0, 50),
          note: rawNote,
          isFree,
          cost: isFree ? 0 : parsedAmount,
          tags: analyzed.tags
        })
      );
      resetCareForm();
      renderAll();
      showToast("Care note added to timeline!");
    }
  });

  $("care-search-input").addEventListener("input", (e) => {
    careSearch = e.target.value;
    renderCareView();
  });

  document.querySelectorAll("#care-filter-chips .chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      careFilter = chip.dataset.filter;
      document.querySelectorAll("#care-filter-chips .chip").forEach((c) => {
        c.classList.toggle("active", c.dataset.filter === careFilter);
      });
      renderCareView();
    });
  });

  // Shortcuts view
  const updateShortcutUrlOnly = () => {
    const app = activeApp();
    const timerMinutes = Number.parseInt($("sc-timer").value, 10) || 0;
    const url = buildShortcutUrl(getLiveOrDeployedBaseUrl(), {
      appliance: app.id,
      type: $("sc-type").value,
      timerMinutes
    });
    $("shortcut-url-output").textContent = url;
  };
  $("sc-type").addEventListener("change", updateShortcutUrlOnly);
  $("sc-timer").addEventListener("input", updateShortcutUrlOnly);
  $("btn-copy-shortcut-url").addEventListener("click", async () => {
    const url = $("shortcut-url-output").textContent;
    try {
      await navigator.clipboard.writeText(url);
      showToast("Shortcut URL copied!");
    } catch {
      showToast("Select & copy the URL box above");
    }
  });
  $("btn-test-shortcut-url").addEventListener("click", () => {
    const type = $("sc-type").value;
    const mins = Number.parseInt($("sc-timer").value, 10) || 0;
    handleLogWash({
      applianceId: state.activeAppliance,
      type,
      timerMinutes: mins > 0 ? mins : null,
      source: "shortcut"
    });
    switchView("home");
  });

  // Settings view
  $("btn-save-settings").addEventListener("click", () => {
    persist(
      updateSettings(state, {
        machineName: $("set-machine-name").value,
        nudgeDays: $("set-nudge-days").value,
        wattage: $("set-wattage").value,
        thresholds: {
          remind: $("set-remind").value,
          warn: $("set-warn").value,
          overdue: $("set-overdue").value
        }
      })
    );
    renderAll();
    showToast("Preferences saved");
  });

  $("set-theme").addEventListener("change", (e) => {
    persist(updateSettings(state, { theme: e.target.value }));
    renderAll();
  });

  $("set-currency").addEventListener("change", (e) => {
    persist(updateSettings(state, { currency: e.target.value }));
    renderAll();
    showToast(`Currency set to ${e.target.value}`);
  });

  $("set-sound").addEventListener("change", (e) => {
    persist(updateSettings(state, { soundEnabled: e.target.checked }));
  });

  $("btn-apply-manual-count").addEventListener("click", () => {
    persist(setManualCount(state, $("set-manual-count").value));
    renderAll();
    showToast(`Count set to ${activeApp().currentCount}`);
  });

  $("btn-export-data").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const dateSlug = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `cyclecare-backup-${dateSlug}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Backup JSON downloaded");
  });

  $("input-import-data").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      persist(normalizeState(parsed));
      renderAll();
      showToast("Backup restored!");
    } catch {
      showToast("Invalid backup JSON file");
    } finally {
      e.target.value = "";
    }
  });

  $("btn-clear-all").addEventListener("click", () => {
    $("modal-clear").hidden = false;
  });
  $("btn-cancel-clear").addEventListener("click", () => {
    $("modal-clear").hidden = true;
  });
  $("btn-confirm-clear").addEventListener("click", () => {
    persist(createDefaultState());
    $("modal-clear").hidden = true;
    renderAll();
    switchView("home");
    showToast("All app data cleared");
  });

  const syncNetworkBadge = () => {
    $("offline-pill").hidden = navigator.onLine;
  };
  window.addEventListener("online", syncNetworkBadge);
  window.addEventListener("offline", syncNetworkBadge);
  syncNetworkBadge();

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      renderAll();
      startTimerLoop();
    }
  });
}

function registerServiceWorker() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {
      // Non-fatal in unsupported/local file contexts
    });
  }
}

bindEvents();
handleIncomingUrlActions();
renderAll();
startTimerLoop();
registerServiceWorker();
