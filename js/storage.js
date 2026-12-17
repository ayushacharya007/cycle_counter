/**
 * CycleCare state, persistence, threshold evaluation, and URL action helpers.
 * Pure functions are exported so they can be tested without a browser DOM.
 */

export const STORAGE_KEY = "cyclecare.state.v1";
export const VALID_CYCLE_TYPES = ["Normal", "Quick", "Heavy", "Delicate", "Hot", "Eco"];
export const DEFAULT_FALLBACK_URL = "https://ayushacharya007.github.io/cycle_counter/";

export const DEFAULT_PRESETS = [
  { id: "p30", minutes: 30, label: "Quick" },
  { id: "p45", minutes: 45, label: "Normal" },
  { id: "p60", minutes: 60, label: "Deep" },
  { id: "p90", minutes: 90, label: "Heavy" }
];

function createId(prefix = "id") {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function clampInt(val, min, max, fallback) {
  const num = Number.parseInt(val, 10);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export function createDefaultState() {
  return {
    version: 1,
    currentCount: 0,
    totalLifetimeWashes: 0,
    lastWashAt: null,
    lastDescaleAt: null,
    washHistory: [],
    descaleHistory: [],
    selectedType: "Normal",
    selectedPresetMinutes: 45,
    autoStartTimer: false,
    timer: {
      status: "idle",
      durationSec: 0,
      remainingSec: 0,
      endAt: null,
      label: ""
    },
    settings: {
      machineName: "My Washer",
      theme: "system",
      soundEnabled: true,
      nudgeDays: 7,
      thresholds: {
        remind: 40,
        warn: 45,
        overdue: 50
      },
      presets: DEFAULT_PRESETS.map((p) => ({ ...p }))
    }
  };
}

export function normalizeThresholds(raw) {
  const remind = clampInt(raw?.remind, 1, 498, 40);
  const warn = clampInt(raw?.warn, remind, 499, Math.max(remind, 45));
  const overdue = clampInt(raw?.overdue, warn, 500, Math.max(warn, 50));
  return { remind, warn, overdue };
}

export function normalizeState(raw) {
  const base = createDefaultState();
  if (!raw || typeof raw !== "object") return base;

  const currentCount = clampInt(raw.currentCount, 0, 9999, 0);
  const totalLifetimeWashes = Math.max(
    currentCount,
    clampInt(raw.totalLifetimeWashes, 0, 999999, currentCount)
  );

  const washHistory = Array.isArray(raw.washHistory)
    ? raw.washHistory
        .filter((item) => item && typeof item.timestamp === "number")
        .slice(0, 500)
        .map((item) => ({
          id: typeof item.id === "string" ? item.id : createId("wash"),
          type: VALID_CYCLE_TYPES.includes(item.type) ? item.type : "Normal",
          timestamp: item.timestamp
        }))
    : [];

  const descaleHistory = Array.isArray(raw.descaleHistory)
    ? raw.descaleHistory
        .filter((item) => item && typeof item.timestamp === "number")
        .slice(0, 200)
        .map((item) => ({
          id: typeof item.id === "string" ? item.id : createId("descale"),
          cyclesAtDescale: clampInt(item.cyclesAtDescale, 0, 9999, 0),
          timestamp: item.timestamp,
          note: typeof item.note === "string" ? item.note.slice(0, 80) : "",
          wasOverdue: Boolean(item.wasOverdue)
        }))
    : [];

  const rawPresets = Array.isArray(raw.settings?.presets) ? raw.settings.presets : base.settings.presets;
  const presets = rawPresets
    .filter((p) => p && Number.isFinite(Number(p.minutes)))
    .slice(0, 12)
    .map((p) => ({
      id: typeof p.id === "string" ? p.id : createId("preset"),
      minutes: clampInt(p.minutes, 1, 720, 45),
      label: typeof p.label === "string" ? p.label.trim().slice(0, 20) : ""
    }));

  const rawTheme = raw.settings?.theme;
  const theme = ["system", "light", "dark"].includes(rawTheme) ? rawTheme : "system";

  return {
    version: 1,
    currentCount,
    totalLifetimeWashes,
    lastWashAt: typeof raw.lastWashAt === "number" ? raw.lastWashAt : washHistory[0]?.timestamp ?? null,
    lastDescaleAt:
      typeof raw.lastDescaleAt === "number" ? raw.lastDescaleAt : descaleHistory[0]?.timestamp ?? null,
    washHistory,
    descaleHistory,
    selectedType: VALID_CYCLE_TYPES.includes(raw.selectedType) ? raw.selectedType : "Normal",
    selectedPresetMinutes: clampInt(raw.selectedPresetMinutes, 1, 720, 45),
    autoStartTimer: Boolean(raw.autoStartTimer),
    timer: {
      status: ["idle", "running", "paused", "completed"].includes(raw.timer?.status)
        ? raw.timer.status
        : "idle",
      durationSec: clampInt(raw.timer?.durationSec, 0, 43200, 0),
      remainingSec: clampInt(raw.timer?.remainingSec, 0, 43200, 0),
      endAt: typeof raw.timer?.endAt === "number" ? raw.timer.endAt : null,
      label: typeof raw.timer?.label === "string" ? raw.timer.label.slice(0, 24) : ""
    },
    settings: {
      machineName:
        typeof raw.settings?.machineName === "string" && raw.settings.machineName.trim()
          ? raw.settings.machineName.trim().slice(0, 32)
          : "My Washer",
      theme,
      soundEnabled: raw.settings?.soundEnabled !== undefined ? Boolean(raw.settings.soundEnabled) : true,
      nudgeDays: clampInt(raw.settings?.nudgeDays, 0, 90, 7),
      thresholds: normalizeThresholds(raw.settings?.thresholds),
      presets: presets.length > 0 ? presets : base.settings.presets
    }
  };
}

export function loadState(storageImpl = globalThis.localStorage) {
  try {
    const raw = storageImpl?.getItem(STORAGE_KEY);
    if (!raw) return createDefaultState();
    return normalizeState(JSON.parse(raw));
  } catch {
    return createDefaultState();
  }
}

export function saveState(state, storageImpl = globalThis.localStorage) {
  try {
    storageImpl?.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function computeCycleStatus(count, thresholds) {
  const { remind, warn, overdue } = normalizeThresholds(thresholds);
  const safeCount = Math.max(0, Number(count) || 0);
  const progressRatio = overdue > 0 ? Math.min(1, safeCount / overdue) : 1;
  const remainingToOverdue = Math.max(0, overdue - safeCount);

  if (safeCount >= overdue) {
    return {
      level: "overdue",
      label: `Overdue · ${overdue}+`,
      description: `Descale overdue (${safeCount}/${overdue} cycles). Run a tub clean cycle and reset.`,
      progressRatio,
      remainingToOverdue: 0
    };
  }
  if (safeCount >= warn) {
    return {
      level: "warn",
      label: `Warning · ${warn}+`,
      description: `Descale soon—only ${remainingToOverdue} cycle${remainingToOverdue === 1 ? "" : "s"} until ${overdue}.`,
      progressRatio,
      remainingToOverdue
    };
  }
  if (safeCount >= remind) {
    return {
      level: "remind",
      label: `Reminder · ${remind}+`,
      description: `Approaching descale window (${safeCount}/${overdue}). Plan a clean cycle soon.`,
      progressRatio,
      remainingToOverdue
    };
  }
  return {
    level: "healthy",
    label: "Healthy",
    description: `${remainingToOverdue} cycle${remainingToOverdue === 1 ? "" : "s"} until ${overdue}-cycle limit.`,
    progressRatio,
    remainingToOverdue
  };
}

export function logWashCycle(state, { type = state.selectedType, timestamp = Date.now() } = {}) {
  const cycleType = VALID_CYCLE_TYPES.includes(type) ? type : "Normal";
  const entry = {
    id: createId("wash"),
    type: cycleType,
    timestamp
  };
  return {
    ...state,
    currentCount: state.currentCount + 1,
    totalLifetimeWashes: state.totalLifetimeWashes + 1,
    lastWashAt: timestamp,
    selectedType: cycleType,
    washHistory: [entry, ...state.washHistory].slice(0, 500)
  };
}

export function undoLastWash(state) {
  if (state.currentCount <= 0 && state.washHistory.length === 0) {
    return state;
  }
  const nextHistory = state.washHistory.slice(1);
  return {
    ...state,
    currentCount: Math.max(0, state.currentCount - 1),
    totalLifetimeWashes: Math.max(0, state.totalLifetimeWashes - 1),
    lastWashAt: nextHistory[0]?.timestamp ?? null,
    washHistory: nextHistory
  };
}

export function deleteWashEntry(state, id) {
  const index = state.washHistory.findIndex((item) => item.id === id);
  if (index === -1) return state;
  const nextHistory = state.washHistory.filter((item) => item.id !== id);
  return {
    ...state,
    currentCount: Math.max(0, state.currentCount - 1),
    totalLifetimeWashes: Math.max(0, state.totalLifetimeWashes - 1),
    lastWashAt: nextHistory[0]?.timestamp ?? null,
    washHistory: nextHistory
  };
}

export function recordDescale(state, { note = "", timestamp = Date.now() } = {}) {
  const entry = {
    id: createId("descale"),
    cyclesAtDescale: state.currentCount,
    timestamp,
    note: String(note || "").trim().slice(0, 80),
    wasOverdue: state.currentCount >= state.settings.thresholds.overdue
  };
  return {
    ...state,
    currentCount: 0,
    lastDescaleAt: timestamp,
    descaleHistory: [entry, ...state.descaleHistory].slice(0, 200)
  };
}

export function setManualCount(state, count) {
  const nextCount = clampInt(count, 0, 999, state.currentCount);
  const delta = nextCount - state.currentCount;
  return {
    ...state,
    currentCount: nextCount,
    totalLifetimeWashes: Math.max(nextCount, state.totalLifetimeWashes + delta)
  };
}

export function updateSettings(state, partial) {
  const current = state.settings;
  const nextThresholds = partial.thresholds
    ? normalizeThresholds(partial.thresholds)
    : current.thresholds;
  const machineName =
    typeof partial.machineName === "string" && partial.machineName.trim()
      ? partial.machineName.trim().slice(0, 32)
      : current.machineName;
  const theme = ["system", "light", "dark"].includes(partial.theme) ? partial.theme : current.theme;
  const soundEnabled =
    partial.soundEnabled !== undefined ? Boolean(partial.soundEnabled) : current.soundEnabled;
  const nudgeDays =
    partial.nudgeDays !== undefined ? clampInt(partial.nudgeDays, 0, 90, current.nudgeDays) : current.nudgeDays;

  return {
    ...state,
    settings: {
      ...current,
      machineName,
      theme,
      soundEnabled,
      nudgeDays,
      thresholds: nextThresholds
    }
  };
}

export function addCustomPreset(state, { minutes, label = "" }) {
  const safeMinutes = clampInt(minutes, 1, 720, 45);
  const cleanLabel = String(label || "").trim().slice(0, 20);
  const exists = state.settings.presets.some(
    (p) => p.minutes === safeMinutes && p.label.toLowerCase() === cleanLabel.toLowerCase()
  );
  if (exists) return state;

  const nextPresets = [
    ...state.settings.presets,
    { id: createId("preset"), minutes: safeMinutes, label: cleanLabel }
  ]
    .sort((a, b) => a.minutes - b.minutes)
    .slice(0, 12);

  return {
    ...state,
    selectedPresetMinutes: safeMinutes,
    settings: {
      ...state.settings,
      presets: nextPresets
    }
  };
}

export function removePreset(state, id) {
  if (state.settings.presets.length <= 1) return state;
  const nextPresets = state.settings.presets.filter((p) => p.id !== id);
  return {
    ...state,
    settings: {
      ...state.settings,
      presets: nextPresets
    }
  };
}

export function computeHistoryStats(state, now = Date.now()) {
  const totalDescales = state.descaleHistory.length;
  const avgPerDescale =
    totalDescales > 0
      ? Math.round(
          state.descaleHistory.reduce((sum, item) => sum + item.cyclesAtDescale, 0) / totalDescales
        )
      : null;

  const msPerDay = 86400000;
  const daysSinceLastWash =
    typeof state.lastWashAt === "number"
      ? Math.max(0, Math.floor((now - state.lastWashAt) / msPerDay))
      : null;
  const daysSinceLastDescale =
    typeof state.lastDescaleAt === "number"
      ? Math.max(0, Math.floor((now - state.lastDescaleAt) / msPerDay))
      : null;

  return {
    totalLifetimeWashes: state.totalLifetimeWashes,
    totalDescales,
    avgPerDescale,
    daysSinceLastWash,
    daysSinceLastDescale
  };
}

export function parseShortcutParams(searchString) {
  const params = new URLSearchParams(searchString || "");
  const action = params.get("action") === "log" ? "log" : null;
  const rawType = params.get("type");
  const type = VALID_CYCLE_TYPES.includes(rawType) ? rawType : null;
  const rawTimer = Number.parseInt(params.get("timer") || "", 10);
  const timerMinutes = Number.isFinite(rawTimer) && rawTimer > 0 && rawTimer <= 720 ? rawTimer : null;
  return { action, type, timerMinutes };
}

export function buildShortcutUrl(baseUrl, { type = "Normal", timerMinutes = 0 } = {}) {
  const cleanBase = baseUrl || DEFAULT_FALLBACK_URL;
  const url = new URL(cleanBase);
  url.search = "";
  url.searchParams.set("action", "log");
  if (type && VALID_CYCLE_TYPES.includes(type) && type !== "Normal") {
    url.searchParams.set("type", type);
  }
  const mins = Number.parseInt(timerMinutes, 10);
  if (Number.isFinite(mins) && mins > 0 && mins <= 720) {
    url.searchParams.set("timer", String(mins));
  }
  return url.toString();
}
