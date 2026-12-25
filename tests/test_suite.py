"""Automated verification suite for CycleCare PWA."""

import json
import os
import re
import subprocess
import unittest
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class IdCollector(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = set()

    def handle_starttag(self, tag, attrs):
        for k, v in attrs:
            if k == "id" and v:
                self.ids.add(v)


def run_jxa(script_source: str) -> str:
    proc = subprocess.run(
        ["osascript", "-l", "JavaScript", "-e", script_source],
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        raise AssertionError(f"JXA execution failed:\nSTDERR: {proc.stderr}\nSTDOUT: {proc.stdout}")
    return proc.stdout.strip()


def strip_esm(source: str) -> str:
    # Remove import blocks and export keywords for direct JavaScriptCore evaluation
    source = re.sub(r"import\s+\{[\s\S]*?\}\s+from\s+[\"'][^\"']+[\"'];?", "", source)
    source = re.sub(r"^\s*export\s+", "", source, flags=re.MULTILINE)
    return source


class CycleCareStaticAndLogicTests(unittest.TestCase):
    def test_manifest_and_sw_assets_exist(self):
        manifest = json.loads((ROOT / "manifest.webmanifest").read_text(encoding="utf-8"))
        self.assertEqual(manifest["display"], "standalone")
        for icon in manifest["icons"]:
            rel = icon["src"].lstrip("./")
            path = ROOT / rel
            self.assertTrue(path.is_file(), f"Missing manifest icon: {path}")
            self.assertGreater(path.stat().st_size, 0)

        sw_text = (ROOT / "sw.js").read_text(encoding="utf-8")
        match = re.search(r"APP_SHELL\s*=\s*\[([\s\S]*?)\];", sw_text)
        self.assertIsNotNone(match, "APP_SHELL array missing in sw.js")
        entries = re.findall(r'["\']([^"\']+)["\']', match.group(1))
        self.assertGreater(len(entries), 5)
        for entry in entries:
            if entry == "./":
                continue
            path = ROOT / entry.lstrip("./")
            self.assertTrue(path.is_file(), f"Missing sw.js asset: {path}")

    def test_all_dom_ids_in_app_js_exist_in_html(self):
        parser = IdCollector()
        parser.feed((ROOT / "index.html").read_text(encoding="utf-8"))
        app_js = (ROOT / "js" / "app.js").read_text(encoding="utf-8")
        referenced = set(re.findall(r'\$\(["\']([^"\']+)["\']\)', app_js))
        self.assertGreater(len(referenced), 20)
        missing = sorted(referenced - parser.ids)
        self.assertEqual(missing, [], f"IDs referenced in app.js but missing in index.html: {missing}")

    def test_washer_timer_prompt_uses_hours_and_minutes_without_presets(self):
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        self.assertIn('<label for="washer-timer-hours">Hours</label>', html)
        hours_input = re.search(r'<input id="washer-timer-hours"[^>]*>', html).group()
        self.assertNotIn('value="0"', hours_input)
        self.assertNotIn("required", hours_input)
        self.assertIn('<label for="washer-timer-minutes">Minutes</label>', html)
        minutes_input = re.search(r'<input id="washer-timer-minutes"[^>]*>', html).group()
        self.assertNotIn('value="0"', minutes_input)
        self.assertNotIn("required", minutes_input)
        self.assertNotIn('id="timer-presets"', html)
        self.assertNotIn('id="custom-timer-box"', html)
        self.assertIn('<label for="geyser-timer-minutes">Timer duration (minutes)</label>', html)

    def test_app_js_parses_cleanly(self):
        care_js = strip_esm((ROOT / "js" / "care.js").read_text(encoding="utf-8"))
        storage_js = strip_esm((ROOT / "js" / "storage.js").read_text(encoding="utf-8"))
        timer_js = strip_esm((ROOT / "js" / "timer.js").read_text(encoding="utf-8"))
        app_js = strip_esm((ROOT / "js" / "app.js").read_text(encoding="utf-8"))

        # Check syntax compilation of app.js inside Function constructor
        check_script = (
            "var fn = new Function("
            + json.dumps(care_js + "\n" + storage_js + "\n" + timer_js + "\n" + app_js)
            + ");"
            "JSON.stringify({ compiled: typeof fn === 'function' });"
        )
        out = json.loads(run_jxa(check_script))
        self.assertTrue(out["compiled"])

    def test_storage_and_timer_unit_tests(self):
        care_js = strip_esm((ROOT / "js" / "care.js").read_text(encoding="utf-8"))
        storage_js = strip_esm((ROOT / "js" / "storage.js").read_text(encoding="utf-8"))
        timer_js = strip_esm((ROOT / "js" / "timer.js").read_text(encoding="utf-8"))

        shims = """
        function URLSearchParams(qs) {
          this._map = {};
          var clean = String(qs || "").replace(/^\\?/, "");
          if (clean) {
            var pairs = clean.split("&");
            for (var i = 0; i < pairs.length; i++) {
              var idx = pairs[i].indexOf("=");
              var k = idx >= 0 ? decodeURIComponent(pairs[i].slice(0, idx)) : decodeURIComponent(pairs[i]);
              var v = idx >= 0 ? decodeURIComponent(pairs[i].slice(idx + 1)) : "";
              if (k) this._map[k] = v;
            }
          }
        }
        URLSearchParams.prototype.get = function(k) { return Object.prototype.hasOwnProperty.call(this._map, k) ? this._map[k] : null; };
        URLSearchParams.prototype.set = function(k, v) { this._map[k] = String(v); };
        URLSearchParams.prototype.toString = function() {
          var keys = Object.keys(this._map);
          var out = [];
          for (var i = 0; i < keys.length; i++) {
            out.push(encodeURIComponent(keys[i]) + "=" + encodeURIComponent(this._map[keys[i]]));
          }
          return out.join("&");
        };
        function URL(raw) {
          var qIdx = raw.indexOf("?");
          this._base = qIdx >= 0 ? raw.slice(0, qIdx) : raw;
          this.search = qIdx >= 0 ? raw.slice(qIdx) : "";
          this.searchParams = new URLSearchParams(this.search);
        }
        URL.prototype.toString = function() {
          var qs = this.searchParams.toString();
          return qs ? this._base + "?" + qs : this._base;
        };
        function assert(cond, msg) {
          if (!cond) throw new Error("Assertion failed: " + msg);
        }
        """

        tests = """
        // 1. Default state & thresholds (40 / 45 / 50) - v2 schema
        var s = createDefaultState();
        var washer = s.appliances.washer;
        assert(washer.currentCount === 0, "default count 0");
        assert(washer.settings.thresholds.remind === 40, "default remind 40");
        assert(washer.settings.thresholds.warn === 45, "default warn 45");
        assert(washer.settings.thresholds.overdue === 50, "default overdue 50");

        assert(computeCycleStatus(0, washer.settings.thresholds).level === "healthy", "0 is healthy");
        assert(computeCycleStatus(39, washer.settings.thresholds).level === "healthy", "39 is healthy");
        assert(computeCycleStatus(40, washer.settings.thresholds).level === "remind", "40 is remind");
        assert(computeCycleStatus(44, washer.settings.thresholds).level === "remind", "44 is remind");
        assert(computeCycleStatus(45, washer.settings.thresholds).level === "warn", "45 is warn");
        assert(computeCycleStatus(49, washer.settings.thresholds).level === "warn", "49 is warn");
        assert(computeCycleStatus(50, washer.settings.thresholds).level === "overdue", "50 is overdue");
        assert(computeCycleStatus(61, washer.settings.thresholds).remainingToOverdue === 0, "61 remaining 0");

        // 2. Log, undo, delete, manual adjust
        s = logWashCycle(s, { type: "Heavy", timestamp: 1000000, applianceId: "washer" });
        s = logWashCycle(s, { type: "Quick", timestamp: 2000000, applianceId: "washer" });
        assert(s.appliances.washer.currentCount === 2, "count 2 after 2 logs");
        assert(s.appliances.washer.totalLifetimeWashes === 2, "lifetime 2");
        assert(s.appliances.washer.washHistory[0].type === "Quick", "newest first");

        s = undoLastWash(s, "washer");
        assert(s.appliances.washer.currentCount === 1, "undo brings count to 1");
        assert(s.appliances.washer.washHistory.length === 1, "history len 1");

        s = deleteWashEntry(s, s.appliances.washer.washHistory[0].id, "washer");
        assert(s.appliances.washer.currentCount === 0, "delete brings count to 0");

        s = setManualCount(s, 46, "washer");
        assert(s.appliances.washer.currentCount === 46, "manual count 46");
        s = undoLastWash(s, "washer");
        assert(s.appliances.washer.currentCount === 45, "undo works on manual count too");

        // Geyser sessions have no type picker but still log and accept a chosen timer duration.
        var gs = createDefaultState();
        gs = logWashCycle(gs, {
          applianceId: "geyser",
          timestamp: 2500000,
          durationMinutes: 32
        });
        assert(gs.appliances.geyser.currentCount === 1, "geyser session increments count");
        assert(gs.appliances.geyser.washHistory[0].type === "Heating", "geyser session has a label");
        assert(gs.appliances.geyser.washHistory[0].durationMinutes === 32, "geyser duration is saved");
        assert(gs.appliances.geyser.autoStartTimer === false, "geyser timer is not fixed auto-start");
        var oldGeyser = normalizeState({
          version: 2,
          appliances: {
            geyser: {
              selectedType: null,
              washHistory: [{ timestamp: 2600000, type: null }]
            }
          }
        });
        assert(oldGeyser.appliances.geyser.selectedType === "Heating", "legacy geyser type is normalized");
        assert(oldGeyser.appliances.geyser.washHistory[0].type === "Heating", "legacy geyser history is normalized");

        // 3. Descale recording & reset
        s = recordDescale(s, { note: "Affresh", timestamp: 3000000, applianceId: "washer" });
        assert(s.appliances.washer.currentCount === 0, "descale resets count to 0");
        assert(s.appliances.washer.descaleHistory.length === 1, "1 descale logged");
        assert(s.appliances.washer.descaleHistory[0].cyclesAtDescale === 45, "cyclesAtDescale 45");
        assert(s.appliances.washer.descaleHistory[0].wasOverdue === false, "45 not overdue");

        // 4. Settings validation & custom presets
        s = updateSettings(s, { thresholds: { remind: 35, warn: 30, overdue: 40 } }, "washer");
        assert(s.appliances.washer.settings.thresholds.warn >= s.appliances.washer.settings.thresholds.remind, "warn >= remind enforced");
        assert(s.appliances.washer.settings.thresholds.overdue >= s.appliances.washer.settings.thresholds.warn, "overdue >= warn enforced");

        var presetCountBefore = s.appliances.washer.settings.presets.length;
        s = addCustomPreset(s, { minutes: 105, label: "Sanitize" }, "washer");
        assert(s.appliances.washer.settings.presets.length === presetCountBefore + 1, "custom preset added");
        var added = s.appliances.washer.settings.presets.filter(function(p) { return p.minutes === 105; })[0];
        s = removePreset(s, added.id, "washer");
        assert(s.appliances.washer.settings.presets.length === presetCountBefore, "custom preset removed");

        // 5. Shortcut URL build & parse
        var built = buildShortcutUrl("https://ayushacharya007.github.io/cycle_counter/", { type: "Hot", timerMinutes: 75 });
        assert(built.indexOf("action=log") >= 0 && built.indexOf("type=Hot") >= 0 && built.indexOf("timer=75") >= 0, "built URL params");
        var parsed = parseShortcutParams("?action=log&type=Hot&timer=75");
        assert(parsed.action === "log" && parsed.type === "Hot" && parsed.timerMinutes === 75, "parsed URL params");

        // 6. Malformed backup normalization (v1 schema)
        var norm = normalizeState({ currentCount: -5, settings: { theme: "neon", thresholds: { remind: 0 } } });
        assert(norm.appliances.washer.currentCount === 0, "negative count clamped");
        assert(norm.globalSettings.theme === "system", "invalid theme defaults to system");
        assert(norm.appliances.washer.settings.thresholds.remind === 1, "remind min clamped to 1");

        // 7. Timer lifecycle
        var t0 = 100000000;
        var tm = startTimerState({ minutes: 50, label: "Custom", now: t0 });
        var snap1 = getTimerSnapshot(tm, t0 + 10 * 60 * 1000);
        assert(snap1.status === "running" && snap1.remainingSec === 40 * 60, "timer 40m left");

        tm = pauseTimerState(tm, t0 + 10 * 60 * 1000);
        var snapPaused = getTimerSnapshot(tm, t0 + 30 * 60 * 1000);
        assert(snapPaused.status === "paused" && snapPaused.remainingSec === 40 * 60, "paused stays at 40m");

        tm = resumeTimerState(tm, t0 + 30 * 60 * 1000);
        tm = extendTimerState(tm, 5, t0 + 30 * 60 * 1000);
        var snapExt = getTimerSnapshot(tm, t0 + 30 * 60 * 1000);
        assert(snapExt.remainingSec === 45 * 60, "extended to 45m");

        var snapDone = getTimerSnapshot(tm, t0 + 80 * 60 * 1000);
        assert(snapDone.status === "completed" && snapDone.remainingSec === 0, "timer completed");

        assert(formatDurationClock(3665) === "1:01:05", "clock format H:MM:SS");
        assert(formatPresetMinutes(90) === "1h 30m", "preset format 1h 30m");
        assert(durationPartsToMinutes(0, 38) === 38, "washer timer accepts 38 minutes");
        assert(durationPartsToMinutes(1, 23) === 83, "washer timer accepts 1 hour 23 minutes");
        assert(durationPartsToMinutes("", 24) === 24, "washer timer accepts blank hours");
        assert(durationPartsToMinutes(1, "") === 60, "washer timer accepts blank minutes");
        assert(durationPartsToMinutes("", "") === 0, "blank washer duration is rejected");
        assert(durationPartsToMinutes(1, 24) === 84, "washer timer converts 1 hour 24 minutes to 84 minutes");
        var combinedDuration = startTimerState({ minutes: durationPartsToMinutes(1, 24), now: t0 });
        assert(combinedDuration.durationSec === 84 * 60, "washer timer keeps both duration fields");
        assert(
          formatDurationClock(getTimerSnapshot(combinedDuration, t0).remainingSec) === "1:24:00",
          "washer countdown displays hours and minutes entered"
        );
        assert(durationPartsToMinutes(2, 41) === 161, "washer timer accepts 2 hours 41 minutes");
        assert(durationPartsToMinutes(12, 0) === 720, "washer timer accepts the 12-hour maximum");
        assert(durationPartsToMinutes(12, 1) === 0, "washer timer rejects durations above 12 hours");
        assert(durationPartsToMinutes(0, 0) === 0, "washer timer rejects a zero duration");
        var washerTimerUrl = buildShortcutUrl(
          "https://ayushacharya007.github.io/cycle_counter/",
          { type: "Normal", timerMinutes: durationPartsToMinutes(2, 41) }
        );
        assert(washerTimerUrl.indexOf("timer=161") >= 0, "washer hours and minutes become total shortcut minutes");
        var appleTimerUrl = new URL(buildAppleTimerShortcutUrl(28));
        assert(appleTimerUrl.searchParams.get("name") === "CycleCare Geyser Alarm", "geyser native timer shortcut name");
        assert(appleTimerUrl.searchParams.get("input") === "text", "native timer receives text input");
        assert(appleTimerUrl.searchParams.get("text") === "28", "native timer receives chosen minutes");
        var washerAppleTimerUrl = new URL(buildAppleTimerShortcutUrl(45, "washer"));
        assert(washerAppleTimerUrl.searchParams.get("name") === "CycleCare Washer Alarm", "washer native timer shortcut name");
        assert(washerAppleTimerUrl.searchParams.get("text") === "45", "washer native timer receives chosen minutes");
        var combinedDurationUrl = new URL(buildAppleTimerShortcutUrl(durationPartsToMinutes(1, 24), "washer"));
        assert(combinedDurationUrl.searchParams.get("text") === "84", "washer native timer receives hours and minutes combined");

        // 8. Smart Care Log analyzer, CRUD, and Insights
        var a1 = analyzeCareNote("Replaced inlet valve paid $35");
        assert(a1.category === "part" && !a1.isFree && a1.amount === 35, "parsed part $35");

        var a2 = analyzeCareNote("Deep cleaned drum and filter free under warranty");
        assert(a2.category === "deep_clean" && a2.isFree && a2.amount === 0, "parsed deep clean free");

        var a3 = analyzeCareNote("Technician fixed drain error Rs 1,500");
        assert(a3.category === "repair" && !a3.isFree && a3.amount === 1500, "parsed repair Rs 1500");

        var a4 = analyzeCareNote("Bought affresh descaler tablets ₹450");
        assert(a4.category === "supplies" && !a4.isFree && a4.amount === 450, "parsed supplies 450");

        var a5 = analyzeCareNote("Cleaned filter after 45 cycles");
        assert(a5.category === "deep_clean" && a5.isFree && a5.amount === 0, "ignored cycle count number");

        var cs = createDefaultState();
        cs = logWashCycle(cs, { type: "Normal", timestamp: t0, applianceId: "washer" });
        cs = logWashCycle(cs, { type: "Heavy", timestamp: t0 + 1000, applianceId: "washer" });
        cs = addCareLog(cs, {
          timestamp: t0 + 2000,
          category: "part",
          note: "Replaced drain hose $40",
          isFree: false,
          cost: 40
        }, "washer");
        cs = addCareLog(cs, {
          timestamp: t0 + 3000,
          category: "deep_clean",
          note: "Cleaned drain pump coin trap & filter free",
          isFree: true,
          cost: 0
        }, "washer");
        assert(cs.appliances.washer.careLogs.length === 2, "2 care logs saved");

        var editedId = cs.appliances.washer.careLogs[0].id;
        cs = updateCareLog(cs, editedId, { cost: 10, isFree: false }, "washer");
        assert(cs.appliances.washer.careLogs[0].cost === 10 && !cs.appliances.washer.careLogs[0].isFree, "care log updated");

        cs = recordDescale(cs, { note: "Citric acid", timestamp: t0 + 4000, logToCare: true, isFree: false, cost: 5, applianceId: "washer" });
        assert(cs.appliances.washer.careLogs.length === 3, "descale logged to care timeline");

        var insights = buildCareInsights(cs.appliances.washer, { now: t0 + 5000, kind: "washer" });
        assert(insights.totalSpent === 55, "total spent 40+10+5 = 55");
        assert(insights.paidCount === 3 && insights.freeCount === 0, "paid/free counts accurate");
        assert(insights.topSpendCategory.id === "part", "part is top spend category");
        assert(insights.summaryLines.length >= 3, "summary lines generated");

        var filterCheck = insights.routineStatus.filter(function(r) { return r.id === "filter_clean"; })[0];
        assert(filterCheck.isDue === false, "filter clean marked good");

        cs = deleteCareLog(cs, editedId, "washer");
        assert(cs.appliances.washer.careLogs.length === 2, "care log deleted");

        JSON.stringify({ passed: true });
        """

        out = json.loads(run_jxa(shims + "\n" + care_js + "\n" + storage_js + "\n" + timer_js + "\n" + tests))
        self.assertTrue(out["passed"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
