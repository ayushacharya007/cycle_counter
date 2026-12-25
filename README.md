<div align="center">
  <img src="icons/icon-192.png" alt="CycleCare app icon" width="112">
  <h1>CycleCare</h1>
  <p><strong>A calmer way to care for your washer and geyser.</strong><br>
  Track wash cycles and heating sessions, set reminders, and keep maintenance notes in one place.</p>
  <p>
    <a href="https://ayushacharya007.github.io/cycle_counter/"><img src="https://img.shields.io/badge/OPEN%20CYCLECARE-Try%20the%20app-5B5FEF?style=for-the-badge" alt="Open CycleCare"></a>
    <img src="https://img.shields.io/badge/WORKS-Offline-16A085?style=for-the-badge" alt="Works offline">
    <img src="https://img.shields.io/badge/PRIVACY-On%20your%20device-2185D0?style=for-the-badge" alt="Your data stays on your device">
  </p>
</div>

> **Made for everyday use:** CycleCare is a free, privacy-first Progressive Web App (PWA). It works on iPhone, Android, and desktop—and keeps working offline after its first load.

## Jump to

- [At a glance](#at-a-glance)
- [How CycleCare works](#how-cyclecare-works)
- [Features](#features)
- [Get started on iPhone](#get-started-on-iphone)
- [Create Apple Shortcuts](#create-apple-shortcuts)
- [Publish with GitHub Pages](#publish-with-github-pages)
- [Run and test locally](#run-and-test-locally)

## At a glance

| 🧺 Track appliances | 🧼 Maintain | ⏱️ Time |
|:---:|:---:|:---:|
| Count washer cycles and geyser heating sessions | Get washer descale and geyser service reminders | Set washer time in hours and minutes, geyser time in minutes |

## How CycleCare works

```mermaid
flowchart LR
    A["Choose an appliance"] --> B{"Washer or geyser?"}
    B -- "Washer" --> C["Log a wash and set its time in hours and minutes"]
    B -- "Geyser" --> D["Log a heating session and set its time in minutes"]
    C --> E["Washer cycle count and descale reminders"]
    D --> F["Geyser session count and service reminders"]
    E --> G["Record care and review history"]
    F --> G
```

## Features

| | What you can do |
|---|---|
| 📊 **Washer tracking** | Count Normal, Quick, Heavy, Delicate, Hot, or Eco wash cycles. Undo an accidental log and customize descale reminders (defaults: **40 Remind**, **45 Warn**, **50 Overdue** cycles). |
| 🔥 **Geyser tracking** | Log each time the geyser is switched on, track heating sessions, and customize service reminders (defaults: **365**, **730**, and **1095** sessions). Log geyser flushing and anode checks in its history. |
| 🛠️ **Care journal** | Track cleans, repairs, parts, supplies, and routine checks for the selected appliance. Washer checks include the drain filter, door gasket, and inlet hose. Review maintenance summaries and spending insights. |
| ⏱️ **Simple timers** | Enter washer duration as hours and minutes (for example, 2 hours 41 minutes) and geyser duration in minutes. Pause/resume either timer or add five minutes. The geyser timer reminds you to switch it off; it does not control the appliance. |
| 📲 **Apple Shortcuts** | Log from a shortcut, Action Button, Home Screen, Lock Screen, or Back Tap. On iPhone, optionally start the Clock timer when a washer or geyser timer begins. |
| 🌙 **Comfort and control** | Choose Light, Dark, or Auto theme. Export or import a JSON backup whenever you need one. |
| 🔒 **Private and offline** | Your records stay on your device. The app is designed to work offline after it has loaded once. |

## Get started on iPhone

1. Open [CycleCare](https://ayushacharya007.github.io/cycle_counter/) in **Safari**.
2. Tap **Share** (the square with an arrow) → **Add to Home Screen** → **Add**.
3. Open CycleCare from your Home Screen, choose **Washer** or **Geyser**, and log your first cycle or heating session.

> **Important:** Safari and an installed Home Screen web app keep separate data on iPhone. Choose one place to log appliance activity and stick with it—or use Apple Shortcuts consistently.

## Create Apple Shortcuts

### One-tap “Log Wash” shortcut

This shortcut opens CycleCare and logs a wash. No variables or special permissions needed.

1. Open Apple's **Shortcuts** app and tap **+**.
2. Tap **Add Action**, search for **Open URLs**, and select it.
3. Tap the URL field and paste:
   `https://ayushacharya007.github.io/cycle_counter/?action=log`
4. Tap the shortcut name, rename it **Log Wash**, then tap **Done**.
5. Tap the shortcut to test it. On iPhone 16 Pro Max, assign it under **Settings → Action Button → Shortcut → Log Wash**.

You can also add the shortcut to your Home Screen, use it in a Shortcuts widget (including on the Lock Screen where available), or assign it to **Settings → Accessibility → Touch → Back Tap**. To log a particular wash type or use a timer, create a URL in CycleCare's **Shortcuts** tab and paste that URL into the same **Open URLs** action.

### One-tap “Log Geyser ON” shortcut

This shortcut opens CycleCare and logs a geyser heating session:

1. Create a shortcut with an **Open URLs** action.
2. Use this URL: `https://ayushacharya007.github.io/cycle_counter/?appliance=geyser&action=log`
3. Name the shortcut **Log Geyser ON**. To include an in-app timer, choose **Geyser** in CycleCare's **Shortcuts** tab, enter the timer duration in minutes, and copy the generated URL instead.

### Let a timer ring while CycleCare is closed

The optional Clock integration passes the timer length from CycleCare to a Shortcut, which starts a timer in Apple's **Clock** app. The in-app countdown works without this setup.

#### Set up the Geyser timer shortcut

1. In **Shortcuts**, tap **+** and name the shortcut exactly "**CycleCare+Geyser+Alarm**".
2. Tap **Add Action**, search for **Get Numbers from Input**, and add it.
3. Tap that action's **Input** value and choose **Shortcut Input**.
4. Add **Start Timer** from Apple's **Clock** app.
5. In **Start Timer**, set the duration to the **Numbers** result from the previous action, with the unit set to **minutes**.
6. Tap **Done**. In CycleCare's **Geyser** tab, leave **Also start the iPhone Clock timer** enabled. Allow iOS to open Shortcuts if it asks.

#### Set up the Washer timer shortcut

1. Open Apple's **Shortcuts** app and tap **+** to create a new shortcut.
2. Tap the shortcut name, enter exactly "**CycleCare+Washer+Alarm**", then tap **Done**.
3. Tap **Add Action**, search for **Get Numbers from Input**, and select it.
4. Tap the action's **Input** value and choose **Shortcut Input**.
5. Tap **Add Action**, search for **Start Timer**, and select the action from Apple's **Clock** app.
6. In **Start Timer**, tap the duration value and choose the **Numbers** result from **Get Numbers from Input**. Set the unit to **minutes**.
7. Tap **Done** to save. In CycleCare's washer timer prompt, leave **Also start the iPhone Clock timer** enabled. When starting a washer timer, allow iOS to open Shortcuts if asked.
8. Test it by starting a washer timer in CycleCare; the app converts the hours and minutes you entered to total minutes for the iPhone Clock timer.

> **What is “Shortcut Input”?** CycleCare sends the duration as text. For a washer, CycleCare adds the hours and minutes you entered and sends the total minutes; for a geyser, the entered minutes are sent as-is. **Get Numbers from Input** turns that text into a number for **Start Timer**. Choose **Shortcut Input** for the first action and the **Numbers** result for the timer. You don't need to enable Share Sheet access or select a separate app to provide the input.

```mermaid
flowchart LR
    A["CycleCare"] -->|"sends duration as text"| B["Shortcut Input"]
    B --> C["Get Numbers from Input"]
    C -->|"number of minutes"| D["Clock: Start Timer"]
```

CycleCare opens these shortcuts using Apple's `shortcuts://run-shortcut` URL scheme. See [Apple's guide to running a shortcut from a URL](https://support.apple.com/guide/shortcuts/apd624386f42/ios).

## Publish with GitHub Pages

This is a static website, so GitHub Pages can host it for free:

1. Open the repository on GitHub and go to **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
3. Select branch **`main`** and folder **`/ (root)`**, then click **Save**.
4. After GitHub finishes publishing, open `https://ayushacharya007.github.io/cycle_counter/`.

For a fork or a differently named repository, the published address is usually `https://<your-username>.github.io/<repository-name>/`.

## Run and test locally

Run the automated tests:

```bash
python3 -m unittest tests/test_suite.py -v
```

Start a local web server:

```bash
python3 -m http.server 8080
```

Then visit [http://localhost:8080](http://localhost:8080).
