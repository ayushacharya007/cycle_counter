# CycleCare — Washing Machine Cycle & Descale Tracker

A free ($0), offline-ready, privacy-first Progressive Web App (PWA) designed for **iPhone 16 Pro Max** (and any phone or desktop browser) to track washing machine cycles and remind you when it's time to descale.

Live target URL (after enabling GitHub Pages):
`https://ayushacharya007.github.io/cycle_counter/`

## Features

- **Cycle Gauge & Threshold Alerts:** Visual progress ring + milestone bar with alerts at **40 (Remind)**, **45 (Warn)**, and **50 (Overdue)** cycles (all customizable in Settings).
- **Care Log & Smart On-Device Insights:** Add dated notes for deep cleans, part replacements, repairs, or supplies—auto-detects category and cost (`Free / Warranty` vs `Paid`), generates a plain-English maintenance summary, shows categorized spending bars & cost-per-wash, and tracks routine machine health checks (drain filter, door gasket, inlet hose).
- **1-Tap Logging & Undo:** Log cycles by type (`Normal`, `Quick`, `Heavy`, `Delicate`, `Hot`, `Eco`), undo accidental taps, and record descale resets with notes & full history.
- **Custom & Preset Wash Timers:** Quick presets (`30m`, `45m`, `60m`, `90m`), custom hours/minutes input, saveable custom presets, pause/resume/`+5m`, and audio completion chime.
- **iPhone 16 Pro Max Apple Shortcuts Integration:** Built-in URL builder (`?action=log&type=...&timer=...`) so you can log a wash in 1 tap from your **Action Button**, **Home Screen**, **Lock Screen**, or **Back Tap**.
- **100% On-Device & Offline:** Works offline via Service Worker, supports Light/Dark/Auto themes, and exports/imports JSON backups.

---

## Step-by-Step: Deploy for Free on GitHub Pages

1. Go to [github.com/new](https://github.com/new) while signed in as `ayushacharya007`.
2. Name the repository **`cycle_counter`** (Public, so GitHub Pages is 100% free). Do **not** initialize with a README or license.
3. In your terminal inside `/Volumes/Code/Repo/cycle_counter`, push the code:
   ```bash
   git remote add origin https://github.com/ayushacharya007/cycle_counter.git
   git push -u origin main
   ```
4. On GitHub, open your repository → **Settings** → **Pages**.
5. Under **Build and deployment → Source**, choose **Deploy from a branch**.
6. Select branch **`main`** and folder **`/ (root)`**, then click **Save**.
7. Wait ~30–60 seconds and open:
   `https://ayushacharya007.github.io/cycle_counter/`

---

## Step-by-Step: Install on iPhone 16 Pro Max & Setup Apple Shortcut

### Option 1: Install as a Full-Screen App
1. Open `https://ayushacharya007.github.io/cycle_counter/` in **Safari** on your iPhone.
2. Tap **Share** (box with upward arrow) → **Add to Home Screen** → **Add**.

### Option 2: 1-Tap Action Button / Apple Shortcut
> **Important iOS Note:** Safari and Home Screen Web Apps store data separately on iOS. Pick one consistent habit—either always log via the **Apple Shortcut** (Safari) or always tap the **Home Screen App icon**.

1. Open the **Shortcuts** app on your iPhone → tap **+**.
2. Add **Open URLs** → paste `https://ayushacharya007.github.io/cycle_counter/?action=log` (or build a custom URL inside the app's **Shortcuts** tab).
3. *(Optional)* Add **Start Timer** (iPhone's native Clock timer) so an alarm rings even when your phone is locked.
4. Name it **Log Wash**, then assign it in **Settings → Action Button → Shortcut**.

### Geyser timer: ring even when CycleCare is closed

The Geyser timer prompt can start the iPhone's native Clock timer through an Apple Shortcut. This requires a one-time Shortcut setup; the in-app countdown continues to work independently.

1. In **Shortcuts**, create a shortcut named exactly **CycleCare Geyser Alarm**.
2. Add **Get Numbers from Input**.
3. Add **Start Timer**, using the number from the previous action as the duration in minutes.
4. Save the shortcut. When prompted from CycleCare, allow iOS to open it.
5. In CycleCare's Geyser tab, leave **Also start the iPhone Clock timer** enabled when logging a session. The duration you enter is passed to the Shortcut.

CycleCare opens the shortcut using Apple's `shortcuts://run-shortcut` URL scheme. See [Apple's guide to running a shortcut from a URL](https://support.apple.com/guide/shortcuts/apd624386f42/ios).

### Washer timer: ring even when CycleCare is closed

The Washer timer can also start the iPhone's native Clock timer. Set up a second Shortcut named exactly **CycleCare Washer Alarm** with **Get Numbers from Input** followed by **Start Timer**, using the number from the previous action as the duration in minutes. On an iPhone, leave **Also start the iPhone Clock timer** enabled in the Washer timer card; starting a preset, custom, or auto-start timer will then open the Shortcut with its duration.

---

## Local Verification

Run the automated test suite:
```bash
python3 -m unittest tests/test_suite.py -v
```

Preview locally in your browser:
```bash
python3 -m http.server 8080
```
Then visit `http://localhost:8080`.
