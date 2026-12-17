import {
  DEFAULT_FALLBACK_URL,
  addCustomPreset,
  buildShortcutUrl,
  computeCycleStatus,
  computeHistoryStats,
  createDefaultState,
  deleteWashEntry,
  loadState,
  logWashCycle,
  normalizeState,
  parseShortcutParams,
  recordDescale,
  removePreset,
  saveState,
  setManualCount,
  undoLastWash,
  updateSettings
} from "./storage.js";
import {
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

let state = loadState();
let currentView = "home";
let showCustomTimerBox = false;
let timerIntervalId = null;
let chimePlayedForEndAt = null;

const $ = (id) => document.getElementById(id);

function persist(nextState) {
  state = nextState;
  saveState(state);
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
  const theme = state.settings.theme || "system";
  document.documentElement.setAttribute("data-theme", theme);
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

function switchView(viewName) {
  currentView = viewName;
  document.querySelectorAll(".view").forEach((el) => {
    el.hidden = el.id !== `view-${viewName}`;
  });
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === viewName);
  });
  if (viewName === "history") renderHistoryView();
  if (viewName === "shortcuts") renderShortcutBuilder();
  if (viewName === "settings") renderSettingsView();
}

function renderHeroAndStatus() {
  const { thresholds, machineName, nudgeDays } = state.settings;
  const status = computeCycleStatus(state.currentCount, thresholds);

  $("header-machine-name").textContent = machineName;
  $("header-subtitle").textContent = `Descale every ${thresholds.remind}–${thresholds.overdue} cycles`;

  const hero = $("hero-card");
  hero.classList.remove("status-healthy", "status-remind", "status-warn", "status-overdue");
  hero.classList.add(`status-${status.level}`);

  $("status-label").textContent = status.label;
  $("target-label").textContent = `Target: ${thresholds.remind}–${thresholds.overdue} cycles`;
  $("cycle-count").textContent = String(state.currentCount);
  $("cycle-max").textContent = `/ ${thresholds.overdue}`;
  $("gauge-caption").textContent =
    state.currentCount === 1 ? "cycle since descale" : "cycles since descale";

  const offset = GAUGE_CIRCUMFERENCE * (1 - status.progressRatio);
  $("gauge-progress").style.strokeDashoffset = offset.toFixed(2);

  // Milestone bar & tick positions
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
  $("stat-last-wash").textContent = formatRelativeDate(state.lastWashAt) || "Never";
  $("stat-last-descale").textContent = formatRelativeDate(state.lastDescaleAt) || "Not yet";

  // Nudge banner
  const banner = $("nudge-banner");
  const stats = computeHistoryStats(state);
  const isInactiveNudge =
    nudgeDays > 0 && stats.daysSinceLastWash !== null && stats.daysSinceLastWash >= nudgeDays;

  if (status.level === "overdue" || status.level === "warn" || status.level === "remind") {
    banner.hidden = false;
    banner.classList.toggle("is-overdue", status.level === "overdue");
    $("nudge-title").textContent =
      status.level === "overdue"
        ? "Descale Overdue!"
        : status.level === "warn"
          ? "Descale Recommended Soon"
          : "Approaching Descale Window";
    $("nudge-text").textContent = status.description;
    $("btn-nudge-action").textContent = "Mark Descaled";
    $("btn-nudge-action").dataset.nudgeMode = "descale";
  } else if (isInactiveNudge) {
    banner.hidden = false;
    banner.classList.remove("is-overdue");
    $("nudge-title").textContent = `${stats.daysSinceLastWash} days since last wash`;
    $("nudge-text").textContent = "Did you run a laundry load recently and forget to log it?";
    $("btn-nudge-action").textContent = "+1 Log Now";
    $("btn-nudge-action").dataset.nudgeMode = "log";
  } else {
    banner.hidden = true;
  }

  // Action buttons
  $("btn-undo-wash").disabled = state.currentCount <= 0 && state.washHistory.length === 0;
  $("btn-open-descale").classList.toggle("is-ready", state.currentCount >= thresholds.remind);
  $("log-subtext").textContent = state.autoStartTimer
    ? `Logs ${state.selectedType} + starts ${formatPresetMinutes(state.selectedPresetMinutes)} timer`
    : `Counts as ${state.selectedType} wash`;

  document.querySelectorAll("#cycle-type-chips .chip").forEach((chip) => {
    chip.classList.toggle("active", chip.dataset.type === state.selectedType);
  });
}

function renderTimerPanel() {
  $("toggle-auto-timer").checked = Boolean(state.autoStartTimer);
  const snap = getTimerSnapshot(state.timer);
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
    $("timer-meta").textContent = `${snap.label} · Finishes at ${endStr}`;
    $("timer-badge").textContent = "Running";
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
    $("timer-meta").textContent = `${snap.label} · Wash complete!`;
    $("timer-badge").textContent = "Done!";
    $("btn-timer-pause").hidden = true;
    $("btn-timer-plus5").hidden = true;
    $("btn-timer-stop").textContent = "Dismiss";

    if (state.timer.status !== "completed") {
      persist({
        ...state,
        timer: { ...state.timer, status: "completed", remainingSec: 0 }
      });
      if (state.settings.soundEnabled && chimePlayedForEndAt !== snap.endAt) {
        chimePlayedForEndAt = snap.endAt;
        playCompletionChime();
      }
      showToast(`${snap.label} finished! Time to unload.`);
    }
  }
}

function renderTimerPresets() {
  const container = $("timer-presets");
  container.innerHTML = "";

  state.settings.presets.forEach((preset) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "timer-preset-btn";
    if (!showCustomTimerBox && state.selectedPresetMinutes === preset.minutes) {
      btn.classList.add("selected");
    }
    const timeText = formatPresetMinutes(preset.minutes);
    btn.textContent = preset.label ? `${timeText} · ${preset.label}` : timeText;

    btn.addEventListener("click", () => {
      showCustomTimerBox = false;
      $("custom-timer-box").hidden = true;
      const timerLabel = preset.label ? `${preset.label} (${timeText})` : `${timeText} Wash`;
      persist({
        ...state,
        selectedPresetMinutes: preset.minutes,
        timer: startTimerState({ minutes: preset.minutes, label: timerLabel })
      });
      renderAll();
      startTimerLoop();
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

function renderHistoryView() {
  const stats = computeHistoryStats(state);
  $("kpi-total-washes").textContent = String(stats.totalLifetimeWashes);
  $("kpi-total-descales").textContent = String(stats.totalDescales);
  $("kpi-avg-cycles").textContent =
    stats.avgPerDescale !== null ? String(stats.avgPerDescale) : "—";
  $("kpi-days-since").textContent =
    stats.daysSinceLastWash !== null ? `${stats.daysSinceLastWash}d` : "—";

  // Descale History
  const descaleList = $("descale-history-list");
  descaleList.innerHTML = "";
  if (state.descaleHistory.length === 0) {
    const empty = document.createElement("div");
    empty.className = "timeline-empty";
    empty.textContent = "No descale events recorded yet. Reset here after cleaning your drum.";
    descaleList.appendChild(empty);
  } else {
    state.descaleHistory.forEach((entry) => {
      const row = document.createElement("div");
      row.className = "timeline-item";

      const main = document.createElement("div");
      main.className = "timeline-main";

      const title = document.createElement("div");
      title.className = "timeline-title";
      title.textContent = `Descaled after ${entry.cyclesAtDescale} cycle${entry.cyclesAtDescale === 1 ? "" : "s"}`;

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

  // Wash Cycle History
  const washList = $("wash-history-list");
  washList.innerHTML = "";
  $("wash-history-count").textContent = `${state.washHistory.length} logged`;

  if (state.washHistory.length === 0) {
    const empty = document.createElement("div");
    empty.className = "timeline-empty";
    empty.textContent = "No wash cycles logged yet. Tap +1 Log Wash Cycle when you run a load.";
    washList.appendChild(empty);
  } else {
    state.washHistory.slice(0, 60).forEach((entry, idx) => {
      const row = document.createElement("div");
      row.className = "timeline-item";

      const main = document.createElement("div");
      main.className = "timeline-main";

      const title = document.createElement("div");
      title.className = "timeline-title";
      title.textContent = `${entry.type} Wash`;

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
      delBtn.setAttribute("aria-label", "Remove wash entry");
      delBtn.textContent = "×";
      delBtn.addEventListener("click", () => {
        persist(deleteWashEntry(state, entry.id));
        renderAll();
        showToast("Wash entry removed");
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
  const type = $("sc-type").value;
  const timerMinutes = Number.parseInt($("sc-timer").value, 10) || 0;
  const url = buildShortcutUrl(getLiveOrDeployedBaseUrl(), { type, timerMinutes });
  $("shortcut-url-output").textContent = url;
}

function renderSettingsView() {
  $("set-machine-name").value = state.settings.machineName;
  $("set-remind").value = state.settings.thresholds.remind;
  $("set-warn").value = state.settings.thresholds.warn;
  $("set-overdue").value = state.settings.thresholds.overdue;
  $("set-nudge-days").value = state.settings.nudgeDays;
  $("set-theme").value = state.settings.theme;
  $("set-sound").checked = Boolean(state.settings.soundEnabled);
  $("set-manual-count").value = state.currentCount;

  const list = $("settings-presets-list");
  list.innerHTML = "";
  state.settings.presets.forEach((preset) => {
    const tag = document.createElement("span");
    tag.className = "preset-tag";

    const label = document.createElement("span");
    const dur = formatPresetMinutes(preset.minutes);
    label.textContent = preset.label ? `${dur} · ${preset.label}` : dur;
    tag.appendChild(label);

    if (state.settings.presets.length > 1) {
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
  renderHeroAndStatus();
  renderTimerPanel();
  if (currentView === "history") renderHistoryView();
  if (currentView === "shortcuts") renderShortcutBuilder();
  if (currentView === "settings") renderSettingsView();
}

function startTimerLoop() {
  if (timerIntervalId !== null) return;
  const snap = getTimerSnapshot(state.timer);
  if (snap.status !== "running") return;

  timerIntervalId = setInterval(() => {
    const currentSnap = getTimerSnapshot(state.timer);
    renderTimerPanel();
    if (currentSnap.status !== "running") {
      clearInterval(timerIntervalId);
      timerIntervalId = null;
    }
  }, 1000);
}

function handleLogWash({ type = state.selectedType, timerMinutes = null, source = "tap" } = {}) {
  let next = logWashCycle(state, { type });
  if (timerMinutes && timerMinutes > 0) {
    next = {
      ...next,
      selectedPresetMinutes: timerMinutes,
      timer: startTimerState({
        minutes: timerMinutes,
        label: `${type} (${formatPresetMinutes(timerMinutes)})`
      })
    };
  } else if (next.autoStartTimer) {
    const dur = next.selectedPresetMinutes || 45;
    next = {
      ...next,
      timer: startTimerState({
        minutes: dur,
        label: `${type} (${formatPresetMinutes(dur)})`
      })
    };
  }

  persist(next);
  renderAll();
  startTimerLoop();

  const prefix = source === "shortcut" ? "Shortcut logged" : "Logged";
  showToast(`${prefix}: Cycle #${state.currentCount} (${type})`, {
    undoAction: () => {
      persist(undoLastWash(state));
      renderAll();
      showToast("Last cycle undone");
    }
  });
}

function readCustomMinutesInput() {
  const hours = Math.max(0, Number.parseInt($("custom-hours").value, 10) || 0);
  const mins = Math.max(0, Number.parseInt($("custom-minutes").value, 10) || 0);
  const total = Math.min(720, hours * 60 + mins);
  return total > 0 ? total : 45;
}

function handleIncomingUrlActions() {
  const parsed = parseShortcutParams(window.location.search);
  if (parsed.action !== "log") return;

  // Clean URL immediately so a browser refresh never double-logs
  const cleanUrl = `${window.location.pathname}${window.location.hash || ""}`;
  window.history.replaceState({}, document.title, cleanUrl);

  handleLogWash({
    type: parsed.type || state.selectedType,
    timerMinutes: parsed.timerMinutes,
    source: "shortcut"
  });
}

function bindEvents() {
  // Navigation
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.view));
  });

  // Quick theme cycle button in header
  $("btn-theme-toggle").addEventListener("click", () => {
    const order = ["system", "light", "dark"];
    const nextTheme = order[(order.indexOf(state.settings.theme) + 1) % order.length];
    persist(updateSettings(state, { theme: nextTheme }));
    renderAll();
    const labels = { system: "Auto theme", light: "Light mode", dark: "Dark mode" };
    showToast(labels[nextTheme]);
  });

  // Cycle type chips
  document.querySelectorAll("#cycle-type-chips .chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      persist({ ...state, selectedType: chip.dataset.type });
      renderHeroAndStatus();
    });
  });

  // Primary Log Wash button
  $("btn-log-wash").addEventListener("click", () => {
    handleLogWash({ type: state.selectedType });
  });

  // Undo last wash
  $("btn-undo-wash").addEventListener("click", () => {
    persist(undoLastWash(state));
    renderAll();
    showToast("Last wash removed");
  });

  // Nudge banner action
  $("btn-nudge-action").addEventListener("click", (e) => {
    if (e.currentTarget.dataset.nudgeMode === "log") {
      handleLogWash({ type: state.selectedType });
    } else {
      $("descale-note-input").value = "";
      $("modal-descale").hidden = false;
    }
  });

  // Descale modal
  const openDescaleModal = () => {
    $("descale-note-input").value = "";
    $("modal-descale-desc").innerHTML = `This will save your current run (<strong>${state.currentCount} cycles</strong>) into Descale History and reset the counter back to <strong>0</strong>.`;
    $("modal-descale").hidden = false;
  };
  $("btn-open-descale").addEventListener("click", openDescaleModal);
  $("btn-history-descale").addEventListener("click", openDescaleModal);
  $("btn-cancel-descale").addEventListener("click", () => {
    $("modal-descale").hidden = true;
  });
  $("btn-confirm-descale").addEventListener("click", () => {
    const note = $("descale-note-input").value;
    persist(recordDescale(state, { note }));
    $("modal-descale").hidden = true;
    renderAll();
    showToast("Descale recorded! Cycle counter reset to 0.");
  });

  // Timer controls
  $("toggle-auto-timer").addEventListener("change", (e) => {
    persist({ ...state, autoStartTimer: e.target.checked });
    renderHeroAndStatus();
  });

  $("btn-start-custom-timer").addEventListener("click", () => {
    const mins = readCustomMinutesInput();
    const labelInput = $("custom-label").value.trim();
    const label = labelInput || `${formatPresetMinutes(mins)} Custom`;
    showCustomTimerBox = false;
    $("custom-timer-box").hidden = true;
    persist({
      ...state,
      selectedPresetMinutes: mins,
      timer: startTimerState({ minutes: mins, label })
    });
    renderAll();
    startTimerLoop();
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
    const snap = getTimerSnapshot(state.timer);
    if (snap.status === "running") {
      persist({ ...state, timer: pauseTimerState(state.timer) });
      if (timerIntervalId !== null) {
        clearInterval(timerIntervalId);
        timerIntervalId = null;
      }
    } else if (snap.status === "paused") {
      persist({ ...state, timer: resumeTimerState(state.timer) });
      startTimerLoop();
    }
    renderTimerPanel();
    renderHeroAndStatus();
  });

  $("btn-timer-plus5").addEventListener("click", () => {
    persist({ ...state, timer: extendTimerState(state.timer, 5) });
    renderTimerPanel();
  });

  $("btn-timer-stop").addEventListener("click", () => {
    persist({ ...state, timer: stopTimerState() });
    if (timerIntervalId !== null) {
      clearInterval(timerIntervalId);
      timerIntervalId = null;
    }
    renderTimerPanel();
    renderHeroAndStatus();
  });

  // Shortcuts view
  $("sc-type").addEventListener("change", renderShortcutBuilder);
  $("sc-timer").addEventListener("input", renderShortcutBuilder);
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
    handleLogWash({ type, timerMinutes: mins > 0 ? mins : null, source: "shortcut" });
    switchView("home");
  });

  // Settings view
  $("btn-save-settings").addEventListener("click", () => {
    persist(
      updateSettings(state, {
        machineName: $("set-machine-name").value,
        nudgeDays: $("set-nudge-days").value,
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

  $("set-sound").addEventListener("change", (e) => {
    persist(updateSettings(state, { soundEnabled: e.target.checked }));
  });

  $("btn-apply-manual-count").addEventListener("click", () => {
    persist(setManualCount(state, $("set-manual-count").value));
    renderAll();
    showToast(`Count set to ${state.currentCount}`);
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

  // Connectivity badge + visibility refresh (keeps timer accurate when phone unlocks)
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
