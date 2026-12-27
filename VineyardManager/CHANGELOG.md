# Changelog

All notable changes to Vineyard Manager are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project uses [Semantic Versioning](https://semver.org/).

## [1.4.1] — 2026-12-26

Dialog inner scrolling and unsaved-changes guards, a Rows page **View map** button, a 21-day Recent rainfall view with User Guide FAQ, and optional automatic calendar-year season rollover ([PR #11](https://github.com/aingalsbe/VineyardManager/pull/11)).

### Added
- **Dialog inner scrolling & unsaved-changes guard (Slice 1):** Form overlays keep the panel at `max-h-[90dvh]` with its own inner scroll. Backdrop click, Escape, and Cancel prompt before discarding unsaved edits. Unmodified dialogs still close cleanly.
- **Rows page View map (Slice 2):** Rows has a **View map** button that opens the existing vineyard health map dialog. Viewers get a read-only map.
- **Recent rainfall & User Guide FAQ (Slice 3):** Dashboard weather and Metrics show the last 21 days of daily rainfall from `GET /weather/history`, marking days that met or exceeded the vineyard rain threshold. The User Guide FAQ explains the 6:15 AM CT Open-Meteo check, the Setup threshold, and that automatic logging runs only while a season is active.
- **Optional automatic calendar-year season rollover (Slice 4):** Power Users can enable per-vineyard `autoRolloverEnabled`. The scheduler runs only when `SEASON_AUTO_ROLLOVER_ENABLED=true` (default `false`; missing from `api.env` does not fail startup). In the vineyard timezone it auto-closes on/after Dec 31 23:55 and auto-opens on/after Jan 1 while dormant, unless a season was manually reopened after year-end. Planned seasons that already have tasks keep those tasks; empty seasons seed the default calendar.

### Database Migrations
- `20261227010000_add_auto_rollover_enabled` — `Vineyard.autoRolloverEnabled` (`auto_rollover_enabled`, default `false`).
This migration is purely additive and preserves existing partial unique indexes.

## [1.4.0] — 2026-12-23

Configurable rain threshold and rain-logged watering, timely weather and frost alert emails, an installable PWA with phone bottom nav, one-tap row quick actions, field photo notes on work logs, and an in-app User Guide & Quick FAQ ([PR #10](https://github.com/aingalsbe/VineyardManager/pull/10)).

### Added
- **Configurable rain threshold (Slice D):** `Vineyard.rainThresholdInches` (default `0.50`, range `0.1`–`3.0`) editable in Setup by Power Users. The daily rain check uses the vineyard value (falls back to `0.5"`). Weather-sourced watering activities show an `Auto: rain X in` badge, and Metrics notes rain-logged vs. manual watering.
- **Weather & frost alert emails (Slice E):** After the daily rain check and climate-pace refresh, approved categories (`frost`, `sprayWindow`, `wetSpell`, `drySpell`) can email Managers and Power Users. Combined per recipient, deduped via `alert_logs`, with a 3-day per-category cooldown unless severity escalates. Prefs live in Settings. Safe rollout: `ALERT_CRON_ENABLED` defaults `false` and `ALERT_MAIL_MODE` defaults `test` (allowlist). Power User preview / send-test endpoints. Email CTA opens `/tasks?pace=shifts`.
- **Installable PWA, phone bottom nav & 44px touch targets (Slice A):** Web app manifest, iOS home-screen tags, 192/512/maskable/apple-touch icons, and a service worker that caches only hashed `/assets/*` plus the app shell (network-first navigations; `/api/*` never cached). Phones get a bottom nav (`Dashboard`, `Tasks`, `Log Work`, `Harvests`, `More`) with safe-area padding. Remaining sub-44px mobile targets (Sign out, Metrics toggles, map zoom, Setup chips) are bumped to 44px.
- **One-tap row quick-action sheet (Slice B):** Tapping a Dashboard map row opens a phone bottom sheet (centered dialog on desktop) with Log Work, Log Harvest, Complete Due Task, and Record Milestone, prefilled for that row and variety. Complete Due Task lists the row's open tasks plus matching vineyard-wide tasks. Viewers stay read-only.
- **Field photo notes on work logs (Slice C):** Attach one PNG/JPEG/WebP photo to any activity. The browser resizes the image and strips EXIF before upload. The API validates magic bytes, stores the file under `uploads/activities/<id>/`, and serves it only to signed-in users. Photos appear as a thumbnail with a full-size view and stay on disk when a log is soft-deleted. No map underlay and no leaf/AI analysis.
- **In-app User Guide & Quick FAQ (Slice F):** Setup shows a readable guide for every role, collapsible FAQs, a Help link in the account menu that jumps to `/setup#user-guide`, and a Download PDF button for the bundled user guide. The in-app copy covers v1.4.0 phone install, row actions, photo notes, rain threshold, and weather alerts.

### Database Migrations
- `20261223120000_add_rain_threshold_inches` — `Vineyard.rainThresholdInches`.
- `20261223121000_add_alert_logs` — `alert_logs` plus partial unique index `alert_logs_scheduled_once`.
- `20261223140000_add_activity_photo` — `Activity.photoPath` and `Activity.photoContentType`.
All three migrations are purely additive and preserve existing partial unique indexes.

## [1.3.1] — 2026-12-11

Live grape variety research & confirmation modal backed by xAI (`modules/assistant`) with built-in university catalog fallback ([PR #9](https://github.com/aingalsbe/VineyardManager/pull/9)).

### Added
- **Assistant variety lookup API (`POST /api/v1/vineyards/:vid/assistant/variety-lookup`):** Power User endpoint (`requireSetup`, rate-limited 30/15m) calling xAI Responses API (`grok-4-1-fast` with live `web_search`, configured via optional `XAI_API_KEY` / `XAI_MODEL`) using the vineyard's location/climate context, cached 24 hours per `(variety, location)`, with transparent fallback to the built-in university catalog or editable manual entry when `XAI_API_KEY` is unset or unavailable.
- **Interactive confirmation modal (`VarietyLookupDialog`) & `Look up & add`:** Replaced instant-save **Use suggested** with **Look up variety** on every grape in Setup → Varieties & phenology plus **Look up & add** for new grapes. Shows editable Bud break, Harvest window, Growth traits, and Growing note, clickable source citations, and a live preview of unlocked season schedule tasks before saving.
- **Saved growing notes & post-save schedule shortcut:** Stores optional `notes` and `source` inside `Vineyard.varietyProfiles` (JSONB, no database migration required), renders confirmed growing notes inline in Setup, and offers a 1-click **Review schedule updates** button to open Schedule Builder when a season is active.

## [1.3.0] — 2026-12-11

Adaptive Season Timelines (First Bud to Last Harvest): variety-aware schedule building, automatic completion sliding with Undo, live YTD weather/GDD pace & prevailing weather suggestions, observed phenology milestones, visual Season Timeline UI, and Weekly Digest schedule updates ([PR #5](https://github.com/aingalsbe/VineyardManager/pull/5), [PR #6](https://github.com/aingalsbe/VineyardManager/pull/6), [PR #7](https://github.com/aingalsbe/VineyardManager/pull/7), [PR #8](https://github.com/aingalsbe/VineyardManager/pull/8)).

### Added
- **Variety phenology profiles & active-season Schedule Builder (Slice 1):** Added `Vineyard.varietyProfiles` (bud break timing, harvest window, traits: `tight_clusters`, `high_vigor`, `cold_tender`) and active-season schedule generation (`GET /schedule/preview`, `POST /schedule/apply`) backed by 10-year Open-Meteo climate history (or fixed fallback). Keeps vineyard-wide work single-task while emitting variety-specific tasks where biology diverges (early-bud frost watch, high-vigor shoot thinning, tight-cluster canopy airflow, per-variety Brix & harvest windows).
- **Automatic task-completion sliding, manual date pinning & Log Work ↔ Task sync (Slice 2):** Completing a task automatically slides unlocked downstream cadence/dependent tasks with a 1-click **Undo** banner (`POST /schedule/undo-adjustments`). Editing a task due date pins `scheduleMeta.dateLocked` (overridable in the task form). Logging work matching an open task within ±7 days offers a pre-checked **"Also mark '<Task>' complete"** option; logging harvests automatically progresses matching variety harvest tasks.
- **Live YTD GDD pace & prevailing 7-day weather engine (Slice 3):** Evaluates YTD base-50°F growing degree days vs. 10-year normal (`Season.climatePace`, `GET /schedule/pace`) plus 5 prevailing weather rules (GDD pace with ±3-day deadband, spray rain/wind window, wet-spell disease watch, post-bud frost watch, dry-spell irrigation), refreshed daily by the active-season-gated weather cron and reviewable behind a 1-click **"Apply suggested shifts"** panel (`POST /schedule/apply-shifts`).
- **Observed phenology milestones (Slice 4):** Record actual `bud_break`, `bloom`, `veraison`, `first_harvest`, and `dormancy` dates (`Season.milestones`, `GET/POST/DELETE /schedule/milestones` + `/preview`) with strict variety scope isolation, downstream shift preview + Undo, automatic `first_harvest` capture on first pick of each variety in `POST /harvests`, and archival into frozen Past Season snapshots/summaries.
- **Visual Season Timeline UI, Dashboard next-milestone strip & Weekly Digest schedule updates (Slice 5):** Added a `Timeline | List` toggle on Tasks with a 6-stage horizontal progress bar + live **Today** marker, variety filter chips, stage-grouped vertical timeline with Observed vs. Estimated milestone anchors and 1-click **Record actual date** triggers, next-milestone countdown on the Dashboard Season Pace strip, and an optional **"Schedule updates this week"** section in the Monday Weekly Digest email.

### Database Migrations
- `20261211120000_adaptive_schedule_profiles_and_meta` — `Vineyard.varietyProfiles`, `Task.stage`, `Task.variety`, `Task.scheduleMeta`.
- `20261211160000_add_season_climate_pace` — `Season.climatePace`.
- `20261211180000_add_season_milestones` — `Season.milestones`.
All three migrations are purely additive and preserve all existing data and partial unique indexes.

### Fixed
- **`POST /weather/daily-check` upstream error handling:** Open-Meteo failures now return structured `502 WEATHER_UNAVAILABLE` instead of an unhandled `500`.

## [1.2.0] — 2026-12-06

Proportional vine-icon row visuals and active-season automation gating.

### Added
- **Row visuals:** Trellis lines with one vine icon per vine (capped at 40) and a health-colored Row ID + Variety pill on the vineyard health map and the Setup row layout editor.
- **Automation status:** SeasonCard and Settings show whether the daily weather rain check and the weekly digest are on, based on an active season and the server cron switches.

### Changed
- **Active-season gating:** The daily weather rain check and the weekly digest run only while a vineyard has an active season. Vineyards with no active season are skipped (rain check returns `skippedReason: "no_active_season"`).
- **Digest cron default and entrypoint:** `DIGEST_CRON_ENABLED` now accepts `true` or `false`. The digest cron defaults to on when the variable is absent; production must pin both `WEATHER_CRON_ENABLED` and `DIGEST_CRON_ENABLED` to `false` unless Aaron separately enables them.
- **Digest month window removed:** The `DIGEST_SEASON_MONTHS` (March–October) check is gone; season status is the only calendar gate.
- **Minimum row bar length removed:** Bars are strictly proportional to vine count (9 units per vine). The previous 56-unit minimum no longer applies, so rows with fewer than 7 vines draw shorter bars, and rows with no vine count draw longer bars. Saved row positions are unchanged.

## [1.1.0] — 2026-11-25

Security hardening, application efficiency improvements, infrastructure updates, and aligned backlog fixes ([PR #1](https://github.com/aingalsbe/VineyardManager/pull/1)).

### Security
- **HttpOnly session cookies & instant revocation:** Migrated web authentication from `localStorage` JWTs to an `HttpOnly`, `SameSite=Lax`, `Secure` (production) `vm_session` cookie (`Path=/api`) while preserving `Authorization: Bearer` fallback for API/CLI clients. Pinned JWT signing/verification to `HS256` and added `User.tokenVersion` (`token_version`), incremented on logout, password change/reset, role change, disable, delete, and restore.
- **CSRF, HTTP headers, rate limiting & startup guards:** Added `helmet`, `cookie-parser`, `express-rate-limit` (login, forgot-password, reset-password, and API baseline), `trust proxy`, `256kb` JSON body limit, `Origin`/`Referer` + `X-Requested-With: fetch` CSRF checks on cookie-authenticated mutations, and a production startup guard requiring a strong `JWT_SECRET` (≥ 32 chars).
- **Auth & validation hardening:** Equalized unknown-email login timing with a dummy bcrypt compare; made password-reset token consumption atomic inside a transaction with active-user validation and daily expired-token pruning; required `currentPassword` when changing email in Settings; enforced PNG/JPEG/WebP magic-byte verification and `nosniff` + `CSP: default-src 'none'` headers on logo uploads/downloads; tightened shared Zod schemas (password max 72 chars, IANA timezone validation, array/numeric DB bounds, 8 KB activity `details` cap); added same-vineyard validation on harvest row reassignment; sandboxed digest preview CSP; sanitized 500 error and digest failure logs; gated weather `forceRainInches` override to non-production (`Queued #4`).
- **Patched runtime dependency CVEs:** Updated `express`, `multer`, `nodemailer`, and added a `body-parser` override, reducing `pnpm audit --prod` advisories from 22 (1 critical, 7 high, 14 moderate) to 3 high (0 critical, 0 moderate).

### Performance & Efficiency
- **Route-level code splitting (`Bug U5`):** Lazy-loaded route pages with `React.lazy()` + `<Suspense>`, cutting the initial JS bundle from ~888 kB to 349.7 kB (107 kB gzip) and splitting `MetricsPage` (`recharts`, 412.6 kB) into a separate chunk.
- **Frontend fetch deduplication & cancellation:** Shared `vineyard` via `AppOutletContext` (`6× GET /vineyards → 1×`, `3× GET /rows → 1×` on Dashboard), switched logos to direct cookie-authenticated image URLs, and added `AbortController` cancellation across data hooks.
- **Scoring, database & external API efficiency:** Cached `Intl.DateTimeFormat` instances and pre-bucketed open tasks/activities in shared health & metrics scoring; narrowed Prisma `select`s and bounded health/metrics lookback windows; added additive partial live-record indexes (`20261125160000_security_and_perf_indexes`); added optional `?limit=&offset=` pagination on list endpoints; added 8s timeouts, single-flight deduplication, and vineyard-location invalidation to Open-Meteo weather fetches; parallelized weekly digest data assembly; added graceful `SIGTERM`/`SIGINT` shutdown.

### Fixed
- **Digest weather fallback (`Bug D1`):** Replaced raw provider error strings in digest emails with friendly copy and added `rel="noopener noreferrer"` to external links.
- **Resend entrypoint alignment:** Updated `deploy/scripts/api-entrypoint.sh`, `deploy/env/api.env.template`, and `apps/api/.env.example` so `MAIL_TRANSPORT=resend` fails closed when `RESEND_API_KEY` is missing.

### Infrastructure & Developer Experience
- Optimized `deploy/Dockerfile` layer caching and introduced a slim production-only API runtime stage.
- Hardened `deploy/nginx/abidevine.conf` and `deploy/nginx/web-static.conf` (HTTP/2, gzip, HSTS, CSP, security headers, proxy timeouts, and static asset cache headers).
- Added live Postgres + uploads backup script `deploy/scripts/backup-prod.sh`.
- Added GitHub Actions CI workflow (`.github/workflows/ci.yml`) covering typecheck, API tests, build, and advisory prod audit.

## [1.0.0] — 2026-11-11

Initial production deployment to `https://abidevine.hipfog.com/`.

- Vineyard setup, row mapping, health overlay, tasks, activities, harvests, metrics, weather, weekly growing-season digest, user management, seasons Step 1 (model, routing, backfill), Resend HTTPS mail transport, and Docker Compose production packaging.
