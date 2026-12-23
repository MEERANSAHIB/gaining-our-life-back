# LifeBack: Feature Plan v3

A build plan for twelve new features, written against the codebase as of `main @ 15e8a5e`
(December 2026). Every feature stays on the $0 stack: Vercel Hobby, Render Free, Neon Free,
the Gemini free tier, Firebase Spark and GitHub Actions. The one optional cost is the
$25 Google Play registration.

---

## 0. How to read this

Each feature section follows the same layout:

1. **What the user gets.** The experience, in plain words.
2. **How it works.** The architecture and the moving parts.
3. **Data.** New tables and columns, with the Alembic migration.
4. **API.** New endpoints.
5. **Android (native).** Java and manifest work, when the feature needs it.
6. **Frontend.** React components and libraries.
7. **Privacy and security.**
8. **Tests.**
9. **Free-tier limits and risks.**
10. **Done when.** The acceptance checklist.

Size labels assume one person working with Claude: **S** is about 1 session,
**M** is 2–3 sessions, **L** is 4–6 sessions and **XL** is 7 or more.

---

## 1. Build order

| Phase | Features | Why in this order |
|---|---|---|
| **P0 Foundation** | Settings and timezone, urge events, native bridge conventions, versioned APKs | Nearly everything later depends on these |
| **P1 Know** | **F1** Screen-time tracking, **F9** Lock-screen timer | The phone learns what you actually do |
| **P2 Stop** | **F2** App blocker with urge surfing | The headline feature; needs F1's app list and lap state |
| **P3 Remind** | **F4** Push and local notifications | Needs timezone (P0) and, later, risk windows (F5) |
| **P4 Together** | **F3** Accountability squads, **F11** Share cards | Needs push for nudges |
| **P5 Understand** | **F7** Mood journal, **F5** Relapse-risk model, **F6** Coach with memory | Needs data collected in P1–P4 |
| **P6 Harden** | **F10** Encrypted journal, **F8** Offline-first, **F12** Release pipeline | The largest refactors go last, once features are stable |

F12 (the release pipeline) can move earlier at any point, because it makes every later
APK easier to ship. A good time is right after P1.

```
P0 ─┬─ F1 ─┬─ F2 ─┐
    │      └─ F9  │
    ├─ F4 ────────┼─ F3 ─ F11
    └─ F7 ─ F5 ───┴─ F6
                      └─ F10 ─ F8      F12 (any time)
```

---

## 2. P0: Foundation

### 2.1 User settings and timezone

The risk model, push timing, quiet hours, blocker lists and tracked apps all need
per-user preferences and a timezone. Today the `users` table has neither.

**Migration `0003_user_settings`**
- `users.timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata'`. The value is an IANA
  name, validated with `zoneinfo.ZoneInfo`.
- New table `user_settings`:
  - `user_id` (PK, FK to users, ON DELETE CASCADE)
  - `prefs` (JSONB)
  - `updated_at`
- One JSON column, so adding a setting later needs no migration. It is validated by a
  Pydantic model with defaults:
  ```python
  class UserPrefs(BaseModel):
      tracked_packages: list[str] = DEFAULT_SOCIAL_PACKAGES
      auto_relapse: Literal["off", "ask", "auto"] = "ask"
      relapse_grace_minutes: int = Field(3, ge=0, le=30)
      blocker_enabled: bool = False
      blocked_packages: list[str] = []
      blocker_pause_seconds: int = Field(60, ge=10, le=300)
      blocker_unlock_minutes: int = Field(10, ge=1, le=60)
      notif_milestones: bool = True
      notif_risk_windows: bool = True
      notif_squad: bool = True
      quiet_hours: tuple[int, int] = (23, 7)   # local hours [start, end)
      lock_screen_timer: bool = False
  ```
- Add `user_settings` to the RLS owner-policy list (the same pattern as `0002_security_rls`).

**API**
- `GET /api/v1/settings` returns `UserPrefs` plus `timezone`.
- `PATCH /api/v1/settings` merges a partial update and validates it.
- On first load, the frontend sends
  `Intl.DateTimeFormat().resolvedOptions().timeZone` when the stored value differs.

**Fix the existing UTC bucketing in the same change**
- `detox_service.infer_time_bucket()` currently computes Morning / Afternoon / Evening /
  Late Night from the **UTC** hour. For you in IST, a 9 pm relapse is filed as "Afternoon".
- Give it a `tz: ZoneInfo` parameter and pass the user's timezone.
- Migration 0003 also **recomputes `time_of_day_bucket` for existing laps**, assuming
  `Asia/Kolkata` (the only real users so far are in IST), so Patterns becomes correct
  retroactively.

**Frontend**
- A new **Settings** tab (gear icon), split into sections. Each later feature adds its
  own section.

### 2.2 Urge events (replaces the bare counter)

`detox_timers.urges_defeated` is a single integer, so we cannot know *when* urges
happen. F5, F2 and F3 all need timestamps.

**Migration `0004_urge_events`**
```
urge_events(
  id UUID PK,
  user_id UUID FK CASCADE,
  at_ms BIGINT NOT NULL,
  source VARCHAR(20) NOT NULL,   -- 'manual' | 'widget' | 'blocker' | 'notification'
  outcome VARCHAR(20) NOT NULL,  -- 'defeated' | 'gave_in' | 'dismissed'
  package VARCHAR(120) NULL,     -- which app triggered it (blocker)
  client_event_id UUID UNIQUE,   -- idempotency for offline and native queues
  created_at
)
INDEX (user_id, at_ms); RLS owner policy
```
- `POST /timer/urge-defeated` keeps working. It now also inserts an `urge_events` row
  with `source` taken from an optional body field.
- A new `GET /api/v1/urges?from_ms=&to_ms=` serves analytics.
- Keep `urges_defeated` as the denormalised counter the widget shows.
- The same migration adds `detox_laps.client_event_id UUID NULL` with
  `UNIQUE(user_id, client_event_id)`. Relapses from the native outbox (F1/F2) and from
  offline sync (F8) then become idempotent from day one. `UNIQUE(user_id, relapsed_at_ms)`
  stays, but it's a weaker guard.

### 2.2b Row-level security and system tasks (needed by F3, F4 and F5)

`0002_security_rls` uses **`FORCE ROW LEVEL SECURITY`**, so even the table owner only
sees rows where `user_id = current_setting('app.current_user_id')`.

Several things fall out of that:
- A DB session that **doesn't set** the variable sees **zero rows**; it does not bypass RLS.
- A `SECURITY DEFINER` function does **not** help either. It runs as the owner, and FORCE
  applies to the owner too. Only superusers and roles with the `BYPASSRLS` attribute
  skip it, and Neon doesn't let ordinary project roles be created with `BYPASSRLS`.

**Design:** add a second, narrowly-scoped *permissive* policy on the tables that system
tasks must read across users:
```sql
CREATE POLICY {table}_system_policy ON {table}
  USING (current_setting('app.system_task', true) = 'on')
  WITH CHECK (current_setting('app.system_task', true) = 'on');
```
- Only `database.system_session()`, an async context manager, sets
  `set_config('app.system_task','on', true)`. The `true` makes it transaction-local, so
  it can't leak into a pooled connection.
- It is used **only** by:
  - the internal tick (F4)
  - the nightly risk and streak jobs (F5, F3)
  - the squad status query (F3)
- Request handlers never get it.
- This is the same trust model as today: the app already decides `app.current_user_id`.
- A test greps the codebase so that `system_session` is imported only from an allow-list
  of modules.
- The squad status read happens in Python inside `system_session()`. It checks
  membership first, then `SELECT`s **only** the columns the member's share level allows.
  That replaces the `squad_member_status` SECURITY DEFINER function described in §7.

### 2.3 Native bridge conventions

The widget plugin already set a pattern. Make it explicit before three more plugins arrive.

- **One plugin per area:**
  - `LifebackWidget` (exists)
  - `ScreenTime` (F1)
  - `FocusGuard` (F2)
  - `LapNotification` (F9)
  - `Push` uses `@capacitor/push-notifications` (F4)
- **Shared state store.** A new `NativeStore.java` wraps SharedPreferences under the key
  `lifeback_native`.
  - It holds the lap state (`isRunning`, `lapStartMs`, ...) that the widget already
    saves, so the widget, blocker and notification all read **one** copy.
  - It also holds prefs mirrored from the server (`tracked_packages`, `blocked_packages`, ...).
  - The `LifebackWidget.update()` call becomes `NativeState.sync({lap, prefs})`, and every
    native component is refreshed from it.
- **Native outbox.** Background Java code never holds the user's auth token.
  - Events produced while the app is closed (blocker urges, detected relapses) are
    appended to a JSON-lines queue in `NativeStore`.
  - When the WebView starts or resumes, `nativeOutbox.drain()` in TypeScript reads and
    clears the queue, then POSTs each event using the normal cookie session.
  - Events carry `client_event_id`, so a retry never doubles up.
- **TypeScript wrappers** go in `frontend/src/lib/native/*.ts`, one per plugin. Each is a
  no-op on the web, the same pattern as `nativeWidget.ts`.
- **Pure logic in plain Java classes.** Session building, threshold checks and so on live
  in classes with no Android imports, so they can be unit-tested with JUnit on the build
  machine.

### 2.4 Versioned APKs and in-app update notice

- `versionCode` and `versionName` live in `android/app/build.gradle`. Bump them on every APK.
- `GET /api/v1/app/version` returns `{latest_version_code, min_supported_version_code, download_url}`
  from settings.
- At startup the app compares this with `App.getInfo()` from `@capacitor/app`.
  - If newer: a banner says "New app version, tap to update."
  - If below the minimum: a blocking screen, for when a native plugin changes incompatibly.
- Until F12 exists, `download_url` points to a GitHub Release asset.

**P0 done when:** the settings tab saves and reloads; the timezone is stored; urge taps
create `urge_events` rows; the version banner shows when the server reports a higher
code; all existing tests still pass.

**Size: M**

---

## 3. F1: Real screen-time tracking

### What the user gets
- A **Screen time** card in Patterns:
  - Today's minutes per social app, with icons.
  - A 7- and 30-day trend.
  - The headline: "Before LifeBack you averaged 3h 40m a day; this week 1h 05m."
- During a lap, if a tracked app is used beyond the grace allowance, a notification asks:
  "Looks like you used Instagram for 6 min. Log this as a relapse?" It offers
  **Log relapse** (opens the existing RelapseModal, with platform and time pre-filled)
  and **Not a relapse**.
- In `auto` mode the lap ends automatically and the reflection form waits for the user.

### How it works
- Android's **`UsageStatsManager.queryEvents(begin, end)`** returns foreground and
  background transitions per app.
  - Use `ACTIVITY_RESUMED` / `ACTIVITY_PAUSED` (API 29+).
  - Fall back to `MOVE_TO_FOREGROUND` / `MOVE_TO_BACKGROUND` on API 26–28. minSdk is 26.
- **Permission:** `android.permission.PACKAGE_USAGE_STATS` is a special permission. It
  can't be requested with a dialog.
  - Declare it in the manifest with `tools:ignore="ProtectedPermissions"`.
  - Send the user to `Settings.ACTION_USAGE_ACCESS_SETTINGS`.
  - Check the grant with
    `AppOpsManager.unsafeCheckOpNoThrow(OPSTR_GET_USAGE_STATS, uid, pkg) == MODE_ALLOWED`.
- **When we look:**
  1. **On app open or resume:** query since the last checkpoint, build sessions, store
     daily totals and evaluate relapses.
  2. **In the background:** a WorkManager `PeriodicWorkRequest` every 15 minutes (the
     Android minimum) does the same with the app closed. Android may run it late in Doze;
     that's acceptable for screen-time totals.
  3. **Near real time:** comes from F2's accessibility service when the blocker is on.
     F1 alone does not need instant detection.
- **Session builder** (`UsageSessionizer.java`, pure and unit-tested):
  - Pairs resumed and paused events per package.
  - Clips sessions at the query window edges.
  - Merges gaps under 5 seconds (app switching flicker).
  - Splits sessions at local midnight for daily totals.
- **Relapse rule** (`RelapseDetector.java`, pure). While the lap is running and
  `auto_relapse != off`:
  - Sum the tracked-app foreground time since `lapStartMs`.
  - If it exceeds `relapse_grace_minutes` in any rolling 30-minute window, it's a candidate.
  - Fire **once** per lap, keyed by the lap start, so we never nag twice.
  - Candidate time = the first moment the threshold was crossed, minus the time used so far.
- **App labels and icons:** Android 11+ hides other apps unless they are declared.
  - Add a `<queries>` block listing the default social packages.
  - Do **not** use `QUERY_ALL_PACKAGES`; Play restricts it.
  - For user-added apps, choose from installed launcher apps with
    `<queries><intent><action MAIN/><category LAUNCHER/></intent></queries>`, which is allowed.
- **Default tracked packages:**

  | App | Package |
  |---|---|
  | Instagram | `com.instagram.android` |
  | YouTube | `com.google.android.youtube` |
  | Facebook | `com.facebook.katana` |
  | X | `com.twitter.android` |
  | Snapchat | `com.snapchat.android` |
  | Reddit | `com.reddit.frontpage` |
  | ShareChat | `in.mohalla.sharechat` |
  | Moj | `in.mohalla.video` |
  | Threads | `com.instagram.barcelona` |
  | WhatsApp | `com.whatsapp` (off by default) |

### Data
**Migration `0005_screen_time`**
```
screen_time_daily(
  user_id UUID FK CASCADE,
  day DATE,                     -- user's local date
  package VARCHAR(120),
  foreground_ms BIGINT CHECK >= 0,
  opens INT CHECK >= 0,
  updated_at,
  PRIMARY KEY (user_id, day, package)
)  -- RLS owner policy
```
- Store daily totals only; we never upload raw events. Daily totals are small: about
  10 apps × 365 days, roughly 3,650 rows a year per user.
- Add `detox_laps.source VARCHAR(20) DEFAULT 'manual'` (`manual` | `detected`), so
  analytics can tell auto-detected relapses apart.

### API
- `PUT /api/v1/screen-time/daily` with body `{days: [{day, package, foreground_ms, opens}]}`.
  - At most 500 rows per call.
  - Upsert: last write wins, because the device recomputes the full-day total each time.
- `GET /api/v1/screen-time/summary?range=7d|30d|90d` returns per-app totals, a per-day
  series and a baseline. The baseline is the average of the first 7 tracked days, or a
  self-reported onboarding estimate.

### Android
- `ScreenTimePlugin.java` with these methods:
  - `getPermissionStatus()`
  - `openPermissionSettings()`
  - `getDailyTotals({fromDay, toDay})`
  - `getInstalledApps()` (label, package, icon as a base64 PNG at 48 px)
  - `evaluateNow()`
- `ScreenTimeWorker.java` (WorkManager). Enqueue it unique with policy `KEEP` and
  re-enqueue it on `BOOT_COMPLETED` (receiver plus the `RECEIVE_BOOT_COMPLETED` permission).
- New dependency: `androidx.work:work-runtime` in `app/build.gradle`.
- Manifest additions. Today it only declares `INTERNET`, so add:
  - `PACKAGE_USAGE_STATS`
  - `POST_NOTIFICATIONS`
  - `RECEIVE_BOOT_COMPLETED`
  - the `<queries>` block
- Notification actions route through the existing `MainActivity`
  (`launchMode="singleTask"`) with the `lifeback_action` extra, the same convention as
  the widget, handled in `handleOnNewIntent`.
- Relapse prompt notification:
  - Channel `relapse_check`, importance DEFAULT.
  - Two actions as PendingIntents into MainActivity with extras, reusing the widget's
    `lifeback_action` route, so `onWidgetAction` becomes `onNativeAction`.
  - Requires the `POST_NOTIFICATIONS` runtime permission (Android 13+).

### Frontend
- `ScreenTimeOnboarding.tsx`: explains why, then a button to open Settings. It
  re-checks the grant on `App.addListener('resume')`.
- `ScreenTimeCard.tsx` in Patterns:
  - Horizontal bars per app.
  - A 30-day sparkline drawn in SVG, with no chart library.
  - The before-and-after headline.
- Settings, Tracked apps: the installed-app picker; the auto-relapse mode
  (Off / Ask me / Automatic); the grace minutes slider.
- `RelapseModal` accepts `prefill={platform, relapsedAtMs, source:'detected'}`.

### Privacy and security
- Only aggregates leave the phone. Raw usage events and non-tracked apps' data are never
  uploaded; we filter to `tracked_packages` on the device.
- Add a clear disclosure screen before asking for usage access. Google Play requires this.
- Deleting the account cascades `screen_time_daily`.

### Tests
- **JUnit:**
  - Sessionizer: overlapping events, a missing pause, a session across midnight,
    window clipping.
  - RelapseDetector: under or over the grace time, fire-once, lap restart.
- **pytest:** upsert idempotency, RLS isolation (user A can't read B), summary maths,
  the 500-row cap.
- **Manual on the phone:** grant access, use Instagram for 4 minutes, and see the prompt.
  Then deny access and see the onboarding again.

### Limits and risks
- It can't see Instagram used **inside Chrome**. Chrome shows as Chrome. Document this;
  optionally let the user track Chrome itself.
- Some manufacturers (Xiaomi, Oppo, Vivo, Realme) kill background work aggressively.
  Add a "Battery: set LifeBack to Unrestricted" helper that opens
  `ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` settings. Play forbids requesting the
  exemption directly unless the app's core purpose needs it, so link to the settings page.

**Done when:** after granting access, today's per-app minutes match Android's own
Digital Wellbeing to within ±2 min; the relapse prompt fires once per lap; nothing
crashes when access is revoked.

**Size: L**

---

## 4. F2: App blocker with urge surfing

### What the user gets
- While a lap is running, opening a blocked app (Instagram, for example) shows a
  **full-screen LifeBack pause screen** *before* Instagram appears:
  - A breathing ring (4 s in, 4 s hold, 6 s out) and "You're 2d 14h in. Breathe."
  - The user's own `next_time_plan` from their last relapse: "Last time you said:
    *go for a walk when bored*."
  - **"I'm okay, take me home"** goes to the home screen and logs `urge_events(defeated, source=blocker)`.
  - **"Open anyway"** unlocks only after the countdown (default 60 s). It logs `gave_in`
    and allows that app for `blocker_unlock_minutes`. If use continues past the grace
    time, F1's relapse prompt follows.
- Optional **strict hours**, for example 22:00–07:00, where "Open anyway" is hidden.

### How it works
- An **AccessibilityService** (`FocusGuardService`) receives
  `TYPE_WINDOW_STATE_CHANGED` events with the foreground package **instantly**.
  UsageStats polling can't do that.
  - Service config `res/xml/focus_guard_config.xml`:
    `accessibilityEventTypes="typeWindowStateChanged"`,
    `accessibilityFeedbackType="feedbackGeneric"`, `canRetrieveWindowContent="false"`
    (we never read screen content), `notificationTimeout="300"`, and
    `isAccessibilityTool="false"`.
  - `packageNames` is set at runtime with `setServiceInfo()` to the blocked list, so the
    service only wakes up for those apps.
- **On a blocked package**, provided `NativeStore.lap.isRunning`, the app isn't
  temporarily unlocked, and the debounce (500 ms) has passed:
  - Start `PauseActivity` with `FLAG_ACTIVITY_NEW_TASK | FLAG_ACTIVITY_NO_ANIMATION`.
  - In the manifest the activity uses `excludeFromRecents="true"`,
    `taskAffinity=".pause"`, `launchMode="singleTask"`, and a full-screen night-palette theme.
  - `PauseActivity` is a **native** screen in XML and Java, not the WebView, so it
    appears in under 100 ms.
- **"Take me home":** `performGlobalAction(GLOBAL_ACTION_HOME)` from the service, then
  `finish()`.
- **Back button:** acts like "take me home". Pressing back must not reveal the app.
- **Unlock map:** `{package: unlockUntilMs}` in NativeStore.
- **Outbox:** events written to the native outbox (§2.3) are uploaded when the app next opens.

### Getting the permission (the hard part)
- Accessibility can only be switched on by the user in
  Settings → Accessibility → Installed apps → LifeBack.
- Since Android 13, for **APKs installed outside a store**, Android greys this out as a
  *restricted setting*. The user must first go to App info → ⋮ → **Allow restricted
  settings**, then return.
- Onboarding (`FocusGuardOnboarding.tsx`) walks through this with screenshots:
  1. Explain what we watch: only the names of apps opened, never what's on screen.
  2. Open App info with `ACTION_APPLICATION_DETAILS_SETTINGS` and point to the ⋮ menu.
  3. Open `ACTION_ACCESSIBILITY_SETTINGS`.
  4. Confirm the service is on: `AccessibilityManager.getEnabledAccessibilityServiceList`
     contains ours.
- **Play Store:** this use of accessibility needs a prominent in-app disclosure plus a
  declaration form and video. Digital-wellbeing blockers are a known allowed category but
  are reviewed strictly. For sideloaded APKs, ignore this until F12 targets the Play Store.

### Data
- Uses `urge_events` (P0) with `source='blocker'` and `package`.
- Prefs `blocker_*` live in `user_settings`.
- An optional `strict_hours` field is added to `UserPrefs`; no migration is needed.

### API
- None new. It uses `POST /api/v1/urges` (a batch endpoint for outbox drains, added in P0
  as `POST /urges/batch` with at most 100 events) and the settings endpoints.

### Android files
- `FocusGuardService.java`
- `PauseActivity.java` + `activity_pause.xml` (breathing ring as an animated
  `ValueAnimator` on a custom view)
- `FocusGuardPlugin.java`: `getStatus()`, `openSettings()`, `setConfig()`
- `BlockDecider.java`: the pure, tested decision function
- Manifest: the service with `android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE"`
  and an intent-filter `android.accessibilityservice.AccessibilityService`.

### Frontend
- Settings, **Focus guard**:
  - On/off with live status ("Active" / "Needs permission").
  - Blocked-app picker, reusing F1's installed-app list.
  - Pause length; unlock minutes; strict hours.
- Patterns gets a **"Blocked attempts"** stat: walked away vs opened anyway, per app,
  over time. This is a strong progress signal.

### Privacy and security
- `canRetrieveWindowContent=false`, so we can't read screens at all. Say so in the disclosure.
- The service does nothing while no lap is running.
- Kill switch: switching the blocker off in Settings calls `disableSelf()` on API 24+.

### Tests
- JUnit `BlockDecider`: lap not running, app unlocked or expired, debounce, strict hours,
  package not in list.
- Manual:
  - Open Instagram from the launcher, from a notification and from recents, and confirm
    the pause screen appears each time.
  - Press back; rotate the screen; split screen.
  - Reboot the phone and confirm the service is still on.

### Limits and risks
- Some launchers or manufacturer skins delay accessibility events by about 200 ms, so
  Instagram may flash briefly. Acceptable.
- Users can switch the service off. That's their choice; show "Focus guard is off" in the app.
- Android may restrict accessibility further in future versions. Keep F1's prompt as the fallback.

**Done when:** with a lap running, every route into a blocked app shows the pause screen
within 300 ms; "take me home" never reveals the app; events reach the server after the
next app open; it survives a reboot.

**Size: XL**

---

## 5. F9: Lock-screen lap timer

### What the user gets
- A persistent notification shows "🌙 Lap 3 · 2d 14:22:05", ticking live, with buttons
  **Ride the wave** and **Open**. It can be seen on the lock screen.
- It is optional: Settings → Lock-screen timer.

### How it works
- `NotificationCompat.Builder`:
  - `setUsesChronometer(true)` and `setWhen(lapStartMs - accumulatedMs)`, so Android
    ticks it with no running code.
  - `setOngoing(true)`, `setOnlyAlertOnce(true)`, `setSilent(true)`,
    `VISIBILITY_PUBLIC` (shown on the lock screen), and `CATEGORY_STOPWATCH`.
- Channel `lap_timer`, importance LOW (no sound, no peek).
- Android's chronometer shows hours:minutes:seconds and wraps past 24h in some versions.
  So the **title** carries the day count ("Day 3"), refreshed by the same daily alarm the
  widget uses.
- **No foreground service needed.** It's only a notification. On Android 14+ users can
  swipe away ongoing notifications; we repost it on the next app open and at the daily alarm.
- **Android 16+ (optional):** where supported, request the promoted "Live Update"
  treatment, so it shows as a status-bar chip. Guard with an API check; fall back silently.

### Data and API
- None. It uses the native lap state (§2.3) and the `lock_screen_timer` pref.

### Android
- `LapNotificationPlugin.java`: `show()` / `hide()`. `NativeState.sync` calls it when the
  lap or prefs change.
- Actions reuse the `lifeback_action` routing: `urge` opens UrgeSurferModal.
- Pausing or resetting the lap updates or hides the notification.

### Tests and done when
- Manual: start the lap and check the lock screen ticks; reset and confirm it disappears;
  swipe it away and confirm it comes back on app open; the day count rolls over at 24h.

**Size: S**

---

## 6. F4: Push and local notifications

### What the user gets
- **Milestones** ("24 hours! 🎉", 3 days, 7 days, ...) arrive on time even with the
  app closed.
- **Risk-window check-ins** ("Evenings around 9 pm are usually hard for you. Want to
  ride the wave now?") arrive 15 minutes before the user's top risk windows (from F5;
  until F5 exists, based on simple lap-time stats).
- **Squad nudges and cheers** (F3).
- **Quiet hours** are respected. At most 3 non-milestone pushes a day.

### How it works: two channels
1. **Local notifications** (`@capacitor/local-notifications`, no server):
   - Milestones are known from `lapStartMs`, so when a lap starts or the app syncs,
     schedule the next 3 milestones on the device. On reset, cancel and reschedule.
   - This is free, instant and works offline.
2. **Remote push** via **Firebase Cloud Messaging (FCM)**, Spark plan, $0. Used for
   anything the server decides: risk windows and squad events.
   - **Android app:** `@capacitor/push-notifications`, plus `google-services.json` in
     `android/app/` and the `com.google.gms.google-services` Gradle plugin.
   - **Website:** standard **Web Push with VAPID keys** (`pywebpush`), with no Firebase
     SDK in the browser. Needs a small service worker `push-sw.js` that only shows
     notifications. On iPhone it works only for installed PWAs, iOS 16.4+.
   - **Backend sending:** FCM HTTP v1 API (`POST https://fcm.googleapis.com/v1/projects/{id}/messages:send`).
     - It needs a Google OAuth access token from a Firebase **service-account** key.
     - Sign the JWT with PyJWT RS256 (add `cryptography`), exchange it at
       `oauth2.googleapis.com/token`, and cache the token for 55 minutes.
     - Store the key in the Render setting `FCM_SERVICE_ACCOUNT_JSON`.

### Scheduling on a server that sleeps
- Render Free sleeps after 15 minutes idle, so an in-process timer is unreliable.
- **cron-job.org** (free) calls `POST /api/v1/internal/tick` every **15 minutes** with
  header `X-Cron-Secret: <CRON_SECRET>`.
  - The tick wakes the server and processes due notifications.
  - GitHub Actions `schedule` is a backup, though GitHub can delay those runs by 5–20 minutes.
- **Protect Neon's compute budget.** Neon suspends after about 5 minutes idle, so a
  tick that queries the DB every time would keep it awake about a third to half of every
  hour. That's far more compute than the free plan allows.
  - Render Free runs **one** Gunicorn worker (`WEB_CONCURRENCY=1`), so keep
    `next_due_at` **in process memory**.
  - It's set on boot with one `SELECT min(due_at)`, and updated whenever a notification
    is scheduled or the nightly plan runs.
  - A tick with `now < next_due_at` returns `204` **without touching the DB**.
  - The DB wakes only when something is actually due. That's a few times a day per active
    user.
  - If the app ever runs more than one worker, replace this with a small shared cache.
- Notifications that must be instant (squad cheers and nudges) are sent **inline** in the
  request that creates them; the server and DB are already awake. They don't wait for the
  tick.
- The tick handler, when something is due, inside `system_session()` (§2.2b):
  1. Selects `scheduled_notifications` where `due_at <= now() AND sent_at IS NULL`, with
     `FOR UPDATE SKIP LOCKED` and a limit of 200.
  2. Checks quiet hours, the daily cap, and whether the user's lap state still applies.
  3. Sends to all the user's active device tokens and marks the row sent.
  4. Disables a token after it fails with `UNREGISTERED` or 404.
- Generating risk-window check-ins: a nightly tick (first tick after 00:00 IST) plans
  the next day's check-ins per user from F5's windows.

### Data
**Migration `0007_push`**
```
push_devices(
  id UUID PK,
  user_id UUID FK CASCADE,
  platform VARCHAR(10),          -- 'android' | 'web'
  token TEXT,                    -- FCM token, or JSON web-push subscription
  enabled BOOL DEFAULT true,
  last_seen_at,
  created_at,
  UNIQUE(user_id, token)
)
scheduled_notifications(
  id UUID PK,
  user_id UUID FK CASCADE,
  kind VARCHAR(30),              -- 'risk_window' | 'squad_nudge' | 'squad_cheer' | ...
  due_at TIMESTAMPTZ,
  payload JSONB,
  sent_at TIMESTAMPTZ NULL,
  error VARCHAR(200) NULL,
  INDEX (due_at) WHERE sent_at IS NULL
)
```
Both tables get the owner RLS policy plus the `system_policy` from §2.2b. The tick reads
them through `system_session()`. A session that simply doesn't set the user would see
nothing, because of FORCE RLS.

### API
- `POST /api/v1/push/devices` registers or refreshes a token.
  `DELETE /api/v1/push/devices/{id}` removes one.
- `POST /api/v1/push/test` sends a test push to yourself. Rate-limited.
- `POST /api/v1/internal/tick` checks the cron secret with `secrets.compare_digest`. It
  is not exposed in OpenAPI.
- Settings: the `notif_*` toggles and quiet hours already exist from P0.

### Setup you do once (all free)
1. Create a Firebase project and **link it to the existing Google Cloud project**
   `gaining-our-life-back`.
2. Add an Android app with package `com.gainingourlifeback.app`, then download
   `google-services.json`. This file isn't secret, but keep it out of the public repo anyway.
3. Project settings → Service accounts → Generate new private key. Paste it into the
   Render setting `FCM_SERVICE_ACCOUNT_JSON`.
4. Generate VAPID keys (`vapid --gen`). Put them in the Render settings
   `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`.
5. On cron-job.org, create a job to `POST https://lifeback-api.onrender.com/api/v1/internal/tick`
   every 15 minutes, with the `X-Cron-Secret` header.

### Tests
- pytest:
  - Tick picks only due, unsent rows; respects quiet hours across timezones; respects
    the daily cap.
  - Removes a dead token.
  - Rejects calls without the secret.
- FCM client mocked with `httpx.MockTransport`.
- Manual: the test push arrives with the app killed; a milestone notification arrives
  in airplane mode (local).

### Limits and risks
- Manufacturer battery killers can delay FCM "normal" priority messages. Use `high`
  priority only for squad nudges and risk windows, and sparingly, or Android lowers the
  app's priority.
- The daily cap and quiet hours protect against notification fatigue. This is a detox app.

**Done when:** milestones fire locally on time; a risk-window push arrives within about
10 minutes of schedule; quiet hours hold; turning a toggle off stops that kind.

**Size: L**

---

## 7. F3: Accountability squads

### What the user gets
- **Create a squad** (2–8 people) and share its invite link
  `https://lifeback-beryl.vercel.app/join/AB12CD`. It opens the app if installed,
  otherwise the website.
- The **Squad screen** shows each member's live lap ("Arjun · 3d 02h, still going"),
  today's status and a **squad streak**: days in a row where *nobody* relapsed.
- **Cheer** 👏 sends a push with a short preset message.
- **Nudge** 🫂 ("thinking of you") is limited to 1 per member per day.
- A **feed** shows milestones, relapses (if the member shares them) and cheers.
- **Privacy levels per member:**
  - *Lap time only* (default)
  - *+ relapses*
  - *+ urge count*
- Journals, triggers, feelings and notes are **never** shared.

### How it works
- **Cross-user reads under RLS.** Today every table's policy is
  `user_id = current_user_id`, so squad members can't see each other's timers.
  Don't weaken the owner policy on `detox_timers`. Instead:
  - Add **one service function** `squad_service.member_status(squad_id, caller_id)`.
  - It verifies membership, then reads inside `system_session()` (§2.2b) and returns
    **only** the shared fields: display name, avatar, lap start, is_running, and whatever
    the member's share level allows.
  - That single audited function is the only window into other users' data.
  - (A `SECURITY DEFINER` SQL function doesn't work here; see §2.2b.)
- **Live updates.** Start with **polling**: `GET /squads/{id}/status` every 20 s while the
  Squad screen is visible, with an `ETag` so unchanged responses are 304s. Lap timers tick
  on the client from `lapStartMs`, so polling only needs to catch state changes.
  - Phase 2 (optional): **server-sent events** at `GET /squads/{id}/stream`, with an
    in-process pub/sub (one Render instance, so it's fine), a heartbeat every 25 s, and
    the client reconnecting with `Last-Event-ID`.
  - Test whether Vercel's rewrite passes the stream. If it doesn't, connect directly to
    `lifeback-api.onrender.com` (CORS with credentials is already configured).
- **Events.** Timer start, reset, milestone, cheer and nudge write to `squad_events`.
  A fan-out creates `scheduled_notifications` rows (F4) with `due_at = now()`.
- **Squad streak.** A day (in the squad's timezone, the creator's) counts when no member
  with share level ≥ *+ relapses* logged a relapse. It's computed by the nightly tick and
  stored in `squads.streak_days`.

### Data
**Migration `0008_squads`**
```
squads(
  id UUID PK,
  name VARCHAR(40),
  invite_code CHAR(6) UNIQUE,   -- Crockford base32, no 0/O/1/I
  created_by UUID FK,
  timezone VARCHAR(64),
  streak_days INT DEFAULT 0,
  streak_updated_on DATE,
  created_at
)
squad_members(
  squad_id FK CASCADE,
  user_id FK CASCADE,
  role VARCHAR(10),             -- 'owner' | 'member'
  share_level VARCHAR(20),      -- 'time' | 'relapses' | 'urges'
  joined_at,
  muted_until NULL,
  PRIMARY KEY(squad_id, user_id)
)
squad_events(
  id UUID PK,
  squad_id FK CASCADE,
  actor_id FK,
  target_id FK NULL,
  kind VARCHAR(20),
  payload JSONB,
  created_at,
  INDEX(squad_id, created_at DESC)
)
```
- RLS on all three tables: a user sees rows of squads they belong to. The policy uses
  `EXISTS (SELECT 1 FROM squad_members m WHERE m.squad_id = … AND m.user_id = current_user_id)`.
  - `squad_members` needs the matching self-referencing policy.
  - Test it for policy recursion on Postgres. If recursion bites, read members through
    `system_session()` in the service instead.
- Limits: a user can be in at most 3 squads, and a squad holds at most 8 members.
- The invite code is regenerable by the owner.

### API
| Method | Path | Notes |
|---|---|---|
| POST | `/squads` | Create; returns the invite link |
| GET | `/squads` | My squads |
| POST | `/squads/join` | `{code}`; 404 vs full vs already in |
| GET | `/squads/{id}/status` | Members and shared fields; ETag |
| GET | `/squads/{id}/feed?before=` | Paged, 30 per page |
| POST | `/squads/{id}/cheer` | `{to_user_id, preset}`; rate-limited |
| POST | `/squads/{id}/nudge` | 1 per pair per day |
| PATCH | `/squads/{id}/me` | share_level, mute |
| POST | `/squads/{id}/leave` | The owner leaving transfers ownership or deletes the squad if alone |
| POST | `/squads/{id}/invite/rotate` | Owner only |
| DELETE | `/squads/{id}/members/{uid}` | Owner removes a member |

### Android
- Extend the deep-link intent-filter for `https://lifeback-beryl.vercel.app/join/*`
  using **App Links** (`android:autoVerify="true"`, plus
  `/.well-known/assetlinks.json` served from Vercel with the APK signing-cert SHA-256).
  - Put the file at `frontend/public/.well-known/assetlinks.json`. Vercel serves static
    files before rewrites, so the `/(.*) → /index.html` fallback won't swallow it.
  - Add a `headers` entry giving it `Content-Type: application/json`.
- Until then, the custom scheme `com.gainingourlifeback.app://join/CODE` works from the
  web join page's "Open in app" button.

### Frontend
- A new tab, **Squad**.
- `SquadHome.tsx` (list / create / join), `SquadDetail.tsx` (member cards with ticking
  laps, streak flame, feed), `JoinSquadPage.tsx` (route `/join/:code`; asks you to sign
  in first, then confirms).
- Cheer presets: "Proud of you", "Keep going", "You've got this", "One more hour".
  There is no free text, which avoids moderation and abuse work.

### Privacy and security
- Share level is per squad and defaults to the minimum.
- Show a "What your squad can see" preview card before joining.
- No free text keeps out spam and harassment. Display names already exist; enforce a
  length limit and strip control characters.
- Leaving a squad removes the member's future visibility immediately. Past feed events
  show "Former member".
- Abuse limits: rate limits on cheer and nudge (`limits/service.py` pattern), and a
  maximum of 5 join attempts per hour per IP (stops invite-code guessing:
  32⁶ ≈ 1 billion codes).

### Tests
- pytest:
  - RLS: a non-member gets 404 on status, feed and cheer.
  - `squad_member_status` never returns hidden fields at each share level.
  - Join limits; streak calculation across timezones and relapses; owner transfer.
- Frontend vitest: the member card's ticking maths; the join flow while signed out.

### Limits and risks
- Neon Free: 8 members × polling every 20 s is trivial.
- Render sleeping: the first poll after idle waits about 30–50 s. The existing cold-start
  banner (`onColdStartChange`) already handles that.

**Done when:** two real accounts on two phones can create, join, watch each other's laps
update within 20 s, cheer (push arrives), and leave; a third account can't see anything.

**Size: XL**

---

## 8. F11: Shareable milestone cards

### What the user gets
- At each milestone, and from any lap in the Journal, **Share** creates a 1080×1920
  story image ("7 days free from Instagram 🏆", lap stats, night palette, LifeBack mark).
  It goes straight into the share sheet: WhatsApp, Instagram Story and so on.
- An optional **public link** (`/s/k3J9xQ`) shows a preview card when pasted in chats.

### How it works
- **The image is drawn on the device with `<canvas>`.**
  - Instant, works offline, and costs the server nothing.
  - `renderShareCard(spec) → Blob` lives in `lib/shareCard.ts`. It uses the bundled
    fonts (`document.fonts.ready` first) and draws gradients and text with wrapping.
  - Share it with `@capacitor/share` (writes a temp file with `@capacitor/filesystem`) on
    Android, and with `navigator.share({files})` on the web, falling back to a download.
- **The public link is server-rendered** with **Pillow**. Python is already the backend.
  - `GET /s/{token}` returns a small HTML page with `og:title`, `og:description` and
    `og:image` pointing to `/s/{token}.png`.
  - Vercel rewrites `/s/*` to Render. In `frontend/vercel.json` the rule
    `{"source": "/s/:path*", "destination": "https://lifeback-api.onrender.com/s/:path*"}`
    must sit **above** the `/(.*) → /index.html` fallback. Otherwise crawlers get the
    SPA shell instead of the OG tags.
  - The PNG is rendered once and cached in `cache_entries` (it exists) or as a
    `share_links.png` column (bytea, about 60 KB).
  - The cold-start problem: WhatsApp's preview crawler times out on a sleeping Render.
    **Pre-render when the link is created**, while the user is active and the server is
    awake, and serve with `Cache-Control: public, max-age=31536000, immutable` so Vercel's
    CDN keeps it.

### Data
**Migration `0011_share_links`**
```
share_links(
  token CHAR(10) PK,            -- secrets.token_urlsafe
  user_id FK CASCADE,
  kind VARCHAR(20),
  snapshot JSONB,               -- frozen numbers; never live data
  png BYTEA,
  created_at,
  revoked_at NULL
)
```

### API
- `POST /share-links` with `{kind, lap_id|milestone}` returns `{url}`.
- `DELETE /share-links/{token}` revokes a link.
- `GET /s/{token}` and `GET /s/{token}.png` are public with no auth, show only the snapshot,
  and return 410 when revoked.

### Tests
- Snapshot test for `renderShareCard` (pixel hash in jsdom with `canvas` mocked, or a
  Playwright screenshot).
- pytest: revoked returns 410; the snapshot contains no journal text; the OG HTML is
  escaped.

**Done when:** sharing to WhatsApp on the phone shows the image; a pasted link shows a
preview card; revoking kills it.

**Size: M**

---

## 9. F7: Mood journal with sentiment

### What the user gets
- A **daily check-in** (about 20 seconds):
  - Mood 1–5 (emoji scale), energy 1–5, sleep hours.
  - Optional tags (work, family, lonely, bored, stressed, …).
  - An optional free-text note.
- The note is analysed for **sentiment** (–1…+1) and **emotions**.
- **Patterns** gets a "What predicts your good laps" card, for example: "Your laps after
  7+ hours of sleep are 2.3× longer (based on 21 days)." It appears only with enough data.

### How it works
- The entry saves at once. Analysis runs as a **background job** through the existing
  `background_jobs` and `job_runner` (Postgres backend), with no new infrastructure.
- **Gemini structured output.** A prompt in `llm/prompts/v1/journal_sentiment` with
  `responseMimeType: application/json` and a response schema
  `{sentiment: number, emotions: string[≤3 from fixed list], risk_flag: boolean}`.
  - Goes through the existing gateway, so it gets caching, usage accounting, fallback
    model and prompt-injection screening (`security/injection.py`).
- **Encrypted notes never reach the LLM.** The analysis job selects only rows with
  `note IS NOT NULL AND note_ciphertext IS NULL`, and asserts it again before calling the
  gateway (F10). The F6 embedding job has the same guard.
- **`risk_flag` safety.** If the note suggests self-harm, the app shows a gentle card
  with crisis resources (India: Tele-MANAS 14416) and never calls the AI coach on it.
  **Keyword check on the device first** (no network needed), with the model flag as a
  second layer.
- **Correlations** are computed on the backend in pure Python:
  - Spearman rank correlation between each daily factor and the duration of the lap
    running that day.
  - Shown only when n ≥ 14 and |ρ| ≥ 0.3.
  - Worded as "tends to", never as cause.

### Data
**Migration `0009_journal`**
```
journal_entries(
  id UUID PK,
  user_id FK CASCADE,
  day DATE,                     -- local
  mood SMALLINT 1..5,
  energy SMALLINT 1..5 NULL,
  sleep_hours NUMERIC(3,1) NULL,
  tags JSONB,
  note TEXT NULL,               -- ≤ 2000 chars
  note_ciphertext TEXT NULL,    -- F10
  sentiment NUMERIC(3,2) NULL,
  emotions JSONB NULL,
  analysed_at NULL,
  created_at, updated_at,
  UNIQUE(user_id, day)
)  -- RLS
```

### API
- `PUT /journal/{day}` (upsert; queues analysis when the note changes)
- `GET /journal?from=&to=`
- `DELETE /journal/{day}`
- `GET /journal/insights` (correlations and their n)

### Frontend
- `CheckInSheet.tsx`: a bottom sheet, reachable from Today ("How are you today?") and
  from a 21:00 local notification (F4, opt-in).
- The Journal tab gets a toggle: **Laps | Check-ins**.

### Tests
- pytest: upsert per day; analysis job with the fake provider (it exists); insights hidden
  under n=14; Spearman against a known vector.
- vitest: the crisis keyword check.

**Size: M**

---

## 10. F5: Relapse-risk prediction

### What the user gets
- A **risk heatmap**: 7 days × 24 hours, shaded by how likely a relapse is in that hour,
  with the **top 3 risk windows** called out ("Sun 21:00–23:00").
- It drives F4 check-ins and gives the AI coach better context ("you're entering your
  riskiest hour").

### How it works: explainable first, ML later
- **v1: a smoothed hazard map.**
  - For each of the 168 hour-of-week bins `b`:
    `risk_b = (relapses_b + α·p_global_b) / (exposure_hours_b + α)`.
    - `exposure_hours_b` = how many hours the user was *in a lap* during bin `b`. This
      needs lap start and end times, which we have.
    - `p_global_b` = the anonymous population average per bin, computed nightly and only
      when there are 20 or more users.
    - `α` = 5, a prior strength that lets sparse personal data lean on the population.
  - Urge events (P0) count as a half-weight signal: urges predict relapses.
  - Smooth across neighbouring hours with a [0.25, 0.5, 0.25] kernel.
  - **Cold start:** fewer than 5 laps shows "Need a few more laps to learn your
    patterns" and uses the population map if available.
- **v2 (once a user has 30+ laps):** logistic regression on `(hour_sin, hour_cos, dow
  one-hot, hours_into_lap, slept_hours, mood, urges_last_24h, screen_minutes_today)`.
  - Trained per user with plain gradient descent in NumPy, the only new dependency.
  - Train on the earlier 80% of the timeline, test on the last 20% (time-ordered, never
    shuffled).
  - Ship v2 to a user only if it beats v1 on that user's held-out data.
- **When it runs:** a nightly job (tick-triggered, §6) recomputes for users active in the
  last 7 days and stores the result. No live computation per request.

### Data
**Migration `0010_risk`**
```
risk_profiles(
  user_id PK FK CASCADE,
  model_version VARCHAR(10),
  heatmap JSONB,                -- 168 floats
  top_windows JSONB,
  metrics JSONB,                -- brier, n_laps, ...
  computed_at
)  -- RLS
```

### API
- `GET /insights/risk` returns the heatmap, windows and model info.

### Frontend
- `RiskHeatmap.tsx`: an SVG 7×24 grid with tooltips, in the night palette.
  Colour-blind-safe sequential scale.

### Tests
- pytest: a synthetic user who always relapses on Sunday at 21:00 ranks that window #1;
  the exposure maths; the cold-start path; v2 not used when it doesn't beat v1.

**Size: L**

---

## 11. F6: AI coach with memory and streaming

### What the user gets
- A **Coach chat** tab: real conversation, with answers appearing word by word.
- The coach **remembers**: past relapse reflections, journal notes (unless marked
  private, F10), previous chats and risk windows.
- It quotes your own words back: "Two weeks ago you wrote that walking after dinner helped."
- **Memory panel:** see what the coach remembers; delete any item, or clear everything.

### How it works
- **Retrieval.** On each user message:
  1. Embed the message with the Gemini embedding model (`LLM_EMBEDDING_MODEL` setting,
     768 dimensions).
  2. Fetch the top 6 memories by cosine similarity, plus a recency boost.
  3. Add structured context: current lap, risk window, the last 3 laps.
  4. Compose the prompt from versioned templates in `llm/prompts/v1/coach_chat`.
  5. Stream the reply.
- **Vector store.** **pgvector on Neon** (`CREATE EXTENSION vector`, available on the free tier).
  - Use an HNSW index with `vector_cosine_ops`.
  - Local dev (SQLite) stores embeddings as JSON and computes cosine in Python; the same
    interface sits behind `MemoryStore`.
- **What becomes a memory:**
  - Each lap reflection (`what_happened_before`, `next_time_plan`, feelings).
  - Each non-private journal note.
  - A rolling **chat summary**: every 10 messages, summarise into one memory.
  - Embedding runs as a background job on write. Backfill existing laps once.
- **Streaming.**
  - The backend calls Gemini `streamGenerateContent?alt=sse` and relays chunks to the
    client as **SSE** from `POST /coach/chat` (the response is `text/event-stream`).
  - The frontend reads it with `fetch` plus `ReadableStream`. `EventSource` can't POST.
  - Events: `delta`, `done` (with usage), `error`.
  - The gateway needs a `generate_stream()` alongside `generate()`. It keeps usage
    accounting at stream end; fallback only applies *before* the first token.
  - **Vercel check:** confirm the `/api/v1/*` rewrite streams rather than buffers. If it
    buffers, the chat endpoint calls the Render origin directly.
- **Guardrails.**
  - Keep the injection screening.
  - The system prompt forbids medical or diagnostic claims.
  - The F7 crisis check runs on every user message.
  - Per-user daily message cap (for example 40) through `limits/service.py`, to stay
    inside Gemini's free quota.

### Data
**Migration `0012_coach_memory`** (Postgres: `CREATE EXTENSION IF NOT EXISTS vector`)
```
coach_memories(
  id UUID PK,
  user_id FK CASCADE,
  source_type VARCHAR(20),      -- 'lap' | 'journal' | 'chat_summary' | 'manual'
  source_id UUID NULL,
  text TEXT,                    -- ≤ 1000 chars
  embedding VECTOR(768),
  created_at
)
INDEX USING hnsw (embedding vector_cosine_ops); RLS

coach_conversations(id, user_id, title, created_at, updated_at)                  -- RLS
coach_messages(id, conversation_id FK CASCADE, user_id FK CASCADE, role, content, tokens, created_at)
  -- user_id denormalised so the standard owner policy applies (no RLS-via-join);
  -- it is also picked up by the §15.1 export/delete test
```
- Deleting a lap or journal entry deletes its memory (FK-like cleanup in the service layer).

### API
- `POST /coach/chat` with `{conversation_id?, message}` streams SSE.
- `GET /coach/conversations` and `GET /coach/conversations/{id}`.
- `DELETE /coach/conversations/{id}`.
- `GET /coach/memories` and `DELETE /coach/memories/{id}` (also `DELETE /coach/memories`
  to clear all).

### Tests
- pytest:
  - Retrieval ranks the obviously related memory first, with a fake embedder returning
    fixed vectors.
  - The SSE endpoint emits `delta…done`; a fallback before the first token works.
  - Memories are deleted with their source.
  - Another user's memories are never retrieved (RLS).
  - The daily cap.
- vitest: the stream parser handles chunk boundaries that split a line.

**Size: XL**

---

## 12. F10: End-to-end encrypted journal

### What the user gets
- An optional **Private journal**. Notes marked private are encrypted **on the device**
  with a passphrase, so the server, and anyone with database access, sees only ciphertext.
- An honest trade-off, stated in the UI: the AI coach and sentiment analysis **can't**
  read private notes.

### How it works: WebCrypto only, no libraries
- **Key hierarchy:**
  - A random 256-bit **data key (DEK)** is generated on the device.
  - The **key-encryption key (KEK)** is derived as
    PBKDF2-SHA256(passphrase, 16-byte random salt, **600,000 iterations**).
  - The server stores `wrapped_dek` = AES-KW or AES-GCM(KEK, DEK), plus the `salt` and
    the parameters.
  - Changing the passphrase re-wraps only the DEK; notes aren't re-encrypted.
- **Each note:** AES-256-GCM(DEK, random 12-byte IV, plaintext), with additional
  authenticated data (AAD) `user_id|day`, so ciphertext can't be swapped between entries.
  The stored value is `v1.<iv_b64>.<ct_b64>` in `journal_entries.note_ciphertext`.
- **Recovery key.** At setup, show a 24-word / base32 **recovery key** once (a second
  wrapping of the DEK). Losing both the passphrase and the recovery key means the notes
  are gone. Say so plainly.
- **Unlocking.** The passphrase is asked once per session. The DEK is kept as a
  **non-extractable** `CryptoKey` in memory. Optional "Remember on this device" stores
  the non-extractable key in IndexedDB.
- **Passphrase check:** the server stores an encrypted known value; decrypting it
  confirms the passphrase without storing a hash of it.

### Data
**Migration `0013_e2ee`**
- `user_keys(user_id PK, wrapped_dek, salt, kdf, kdf_params JSONB, recovery_wrapped_dek, check_blob, created_at, rotated_at)` with RLS
- Plus `journal_entries.note_ciphertext` (added in F7's migration).

### API
- `GET/PUT /keys/journal` (the server never sees a plaintext key)
- The journal endpoints accept `note_ciphertext` *or* `note`, never both.

### Tests
- vitest (with Node's WebCrypto):
  - Round trip; a wrong passphrase fails cleanly; the AAD mismatch is rejected.
  - Rotation keeps old notes readable; the recovery-key path works.
- pytest: the server rejects a payload with both fields; ciphertext is never sent to the
  LLM (assert in the job).

**Size: M**

---

## 13. F8: Offline-first sync

### What the user gets
- The app opens and works with **no internet**: start or reset laps, log relapses and
  urges, check in.
- Everything syncs automatically when the connection returns. Phone and laptop end up
  identical.

### The architectural change
Today the server is the source of truth and every action is a live API call. Offline-first
means:

1. **The Android app shell must load offline.** Today `capacitor.config.ts` sets
   `server.url` to Vercel, so the app has nothing to show offline. Two options:
   - **(A) Service worker** (Workbox through `vite-plugin-pwa`) caching the shell. The
     WebView supports service workers, and the website gets offline support too.
     **Spike first:** confirm Capacitor's bridge still injects with a remote URL plus a
     service worker. Specifically test a **cold start in airplane mode** after the app
     was force-stopped. The WebView must load the cached shell, not flash Android's
     "Webpage not available" error before the service worker answers.
   - **(B) Bundle `dist/` into the APK** (remove `server.url`) and add an in-app update
     check that downloads new web bundles, Capgo-style but self-hosted from Vercel.
     More work, and it gives up the "web deploy updates the app" convenience.
   - **Decision:** try A; fall back to B only if the spike fails.
2. **Local database:** IndexedDB through the tiny `idb` library. Stores: `timer`, `laps`,
   `urges`, `journal`, `outbox`, `meta`.
3. **Timer as an event log.** Conflicts are resolvable only if the timer is a sequence of
   events rather than mutable state:
   - `timer_events(id client UUID, user_id, kind: start|reset|backdate|pause, at_ms, payload, device_id, created_at)`
   - State = a deterministic fold of events sorted by `(at_ms, id)`. The same reducer
     exists in **TypeScript and Python**, with shared test vectors in
     `shared/timer_vectors.json`, run by both vitest and pytest.
   - `detox_timers` becomes a cached projection, rebuilt when events arrive.
4. **Outbox.** Every mutation becomes `{client_event_id, kind, body, created_at}` in the
   outbox and applies to IndexedDB **optimistically**.
   - A sync loop (on `online`, app resume, and every 60 s while online) POSTs
     `/sync/push` in batches.
   - The server is idempotent through `client_event_id` (laps already have
     `UNIQUE(user_id, relapsed_at_ms)`, urges get it in P0).
5. **Pull.** `GET /sync/pull?since=<server_cursor>` returns everything changed since the
   cursor across tables. Each synced table gets a monotonically increasing `server_seq`
   (a Postgres sequence), so the cursor is a single number.
6. **Conflicts:**
   - Timer: the event fold handles it by construction.
   - Laps and urges are append-only. Deletion is a tombstone (`deleted_at`).
   - Journal (one per day): last-writer-wins on `updated_at`, plus a "conflict copy" kept
     when both sides edited the note text within the same sync gap.

### Data
**Migration `0014_sync`**
- `timer_events` (RLS)
- `server_seq BIGINT` and `deleted_at` on laps, urges and journal, with a sequence and an
  update trigger
- `devices(id, user_id, name, last_sync_at)`

### Tests
- Shared reducer vectors: interleaved starts and resets from two devices with clock skew.
- pytest: push twice gives one row; the pull cursor never skips; tombstones propagate.
- Playwright (optional): Chrome DevTools offline, act, go online, the second tab
  converges within 60 s.

### Limits and risks
- **This is the biggest refactor here.** It touches App.tsx state management throughout.
  Do it after F1–F7 are stable, behind a `offline_sync` feature flag, and migrate the
  existing timer rows into synthetic `timer_events` once.
- **Clock skew:** use the device clock for `at_ms` (that's what the user meant), but
  correct obvious skew (more than 5 minutes) using the server time returned on each sync.

**Size: XL**

---

## 14. F12: Release pipeline

### What you get
- Pushing a tag such as `v3.1.0` makes GitHub Actions build a **signed release APK and
  AAB** and attach them to a GitHub Release. The in-app update banner (§2.4) points to it.
- Optionally the same pipeline uploads to the Play Console **internal testing** track.

### How it works
1. **Signing key (once, on your PC):**
   `keytool -genkeypair -v -keystore lifeback-release.jks -alias lifeback -keyalg RSA -keysize 4096 -validity 10000`
   - **Back it up in two places.** Losing it means you can never update the app on the
     Play Store again (Play App Signing reduces this risk once enrolled).
   - Base64 it into the GitHub secret `ANDROID_KEYSTORE_B64`, and add
     `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`.
2. **`app/build.gradle` `signingConfigs.release`** reads the environment variables; it
   is missing locally, so debug builds are unaffected.
   - `versionCode` = `GITHUB_RUN_NUMBER + 100`; `versionName` = the tag.
   - Enable `minifyEnabled true` plus R8 keep rules for Capacitor and our plugins.
3. **`.github/workflows/android-release.yml`** (`on: push: tags: ['v*']`):
   - checkout
   - setup-node 20, then `npm ci` and `npm run build` in `frontend/`
   - setup-java temurin 21, plus gradle caching
   - `npx cap sync android`
   - decode the keystore into `$RUNNER_TEMP`
   - `./gradlew assembleRelease bundleRelease`
   - `softprops/action-gh-release` uploads `app-release.apk` and `app-release.aab`
   - (optional) `r0adkll/upload-google-play` to track `internal` with the
     `PLAY_SERVICE_ACCOUNT_JSON` secret
   - finally, a call to the backend admin endpoint (or a manual Render setting edit)
     bumps `latest_version_code`
4. **CI on pull requests:** add `assembleDebug` and JUnit (`./gradlew test`) to `ci.yml`,
   so native code is checked on every PR.
5. **`assetlinks.json`** (F3 App Links) gets the release certificate's SHA-256.

### Costs
- GitHub Actions: free for public repos. A private repo gets 2,000 minutes a month on
  the free plan; an Android build is about 6–8 minutes.
- Play Console: **$25 one-time**, only if you publish there. Sideloading through GitHub
  Releases stays free forever.

### Play Store readiness (only if publishing)
- A privacy policy page (`/privacy`, a static route in the frontend) covering usage
  access, accessibility and data handling.
- A data-safety form.
- The accessibility declaration and video (F2), the usage-access justification (F1) and
  the notification permission rationale.
- Target-SDK requirements: already 37.

**Size: M**

---

## 15. Cross-cutting

### 15.1 Migration sequence
| # | Name | Feature |
|---|---|---|
| 0003 | user_settings, users.timezone | P0 |
| 0004 | urge_events | P0 |
| 0005 | screen_time_daily, detox_laps.source | F1 |
| 0006 | (reserved for F2 if needed) | F2 |
| 0007 | push_devices, scheduled_notifications | F4 |
| 0008 | squads, squad_members, squad_events, helper functions | F3 |
| 0009 | journal_entries | F7 |
| 0010 | risk_profiles | F5 |
| 0011 | share_links | F11 |
| 0012 | pgvector, coach_memories, coach_conversations, coach_messages | F6 |
| 0013 | user_keys | F10 |
| 0014 | timer_events, server_seq, tombstones, devices | F8 |

- Every migration has a working `downgrade()`.
- Postgres-only parts (RLS, pgvector, SECURITY DEFINER) are guarded with
  `if bind.dialect.name == "postgresql"`, the same as 0002.
- Account deletion (`DELETE /account/data`) and the data **export** (`/export/json`) must
  include every new table. Add a test that fails when a new user-owned table is missing
  from the export or delete lists.

### 15.2 Free-tier budget (realistic for you plus about 50 users)
| Resource | Free limit | Expected use | Headroom |
|---|---|---|---|
| Neon storage | 0.5 GB | < 50 MB (embeddings: 768 × 4 B × about 5k memories ≈ 15 MB) | Plenty |
| Neon compute | Free monthly compute allowance; suspends after about 5 min idle | Wakes only for real requests and due notifications, because the tick skips the DB (§6) | OK *only* with the in-memory `next_due_at` guard. Without it, the tick alone would use most of the allowance |
| Render web | 750 h a month, sleeps when idle | cron-job.org every 15 min → **always awake** (about 730 h) | Tight but fits, as the only free Render service |
| Gemini | Per-model RPM and RPD free quotas | Chat cap of 40 a day per user, plus nightly jobs | Watch `usage_events` |
| FCM | Unlimited | — | — |
| cron-job.org | Free | 144 calls a day | — |
| GitHub Actions | Free (public) / 2,000 min (private) | About 10 releases a month × 8 min | OK |
| Vercel | 100 GB bandwidth | Tiny | — |

The key point: the 15-minute tick keeps Render awake about 24/7. That uses roughly 730 of
the 750 free hours for this service, so this must be the only free Render service.
**Alternative:** run the tick only from 06:00 to 24:00 IST (about 560 h).

### 15.2b New dependencies (none are installed today)
| Package | Where | Needed by |
|---|---|---|
| `cryptography` | backend | F4 (PyJWT RS256 for the FCM service-account token) |
| `pywebpush` | backend | F4 (web push) |
| `Pillow` | backend | F11 (OG images) |
| `numpy` | backend | F5 v2 |
| `pgvector` (Python) | backend | F6 (SQLAlchemy `Vector` type) |
| `@capacitor/local-notifications`, `@capacitor/push-notifications` | frontend | F4 |
| `@capacitor/share`, `@capacitor/filesystem` | frontend | F11 |
| `idb`, `vite-plugin-pwa` | frontend | F8 |
| `androidx.work:work-runtime` | Android | F1 |

Add each with the feature that needs it, never ahead of time. That keeps the Render
image and the APK small.

### 15.3 Security checklist (every feature)
- RLS policy on every new user-owned table (the test in §15.1 enforces export and delete).
- Cross-user reads only through `system_session()` (§2.2b), in allow-listed modules.
- Rate limits on every write endpoint through `limits/service.py`.
- No secrets in the repo: `google-services.json`, keystore and service accounts live only
  in Render and GitHub secrets.
- Internal endpoints use a shared secret compared with `secrets.compare_digest`, and are
  excluded from OpenAPI.
- New LLM features go through the gateway (injection screening, usage logging, caps).
- Update `docs/SECURITY.md` and the `RUNBOOK.md` alert list per feature.

### 15.4 Definition of done (every feature)
- Backend: ruff, mypy and pytest green; coverage does not drop below the current 80%.
- Frontend: tsc, eslint (0 warnings), vitest and build green.
- Android: `assembleDebug` plus JUnit green; tested by hand on your phone.
- Deployed to production behind a setting or flag; smoke-tested live.
- Committed on a feature branch under your name only, merged to `main` after your OK.

---

## 16. Rough timeline

At about 3–4 focused sessions a week:

| Weeks | Work |
|---|---|
| 1 | P0 foundation |
| 2–3 | F1 screen-time tracking, F9 lock-screen timer |
| 4–5 | F2 blocker ← the "wow" milestone |
| 5 | F12 release pipeline (makes all later APKs one tag push) |
| 6–7 | F4 push and local notifications |
| 8–9 | F3 squads, F11 share cards |
| 10–11 | F7 journal, F5 risk model |
| 12–13 | F6 coach with memory |
| 14 | F10 encrypted journal |
| 15–17 | F8 offline-first |

About **4 months** for everything. P0 to F2 (about 5 weeks) already gives a product
no simple timer app has.

---

## 17. Open decisions

Decide each one before its phase starts.

1. **F1:** what should `auto_relapse` default to: *Ask me* (recommended) or *Automatic*?
2. **F2:** should strict hours exist in v1, or ship later?
3. **F4:** should the tick run 24/7 (it uses most of Render's free hours) or only 06:00–24:00?
4. **F3:** what is the maximum squad size (8 recommended), and should relapses be shared
   by default (recommended: no)?
5. **F8:** service worker (A) or bundled assets (B)? Decide after a one-day spike.
6. **F12:** publish to the Play Store ($25), or stay with sideloaded APKs?
