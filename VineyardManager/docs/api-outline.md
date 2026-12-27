# API outline (v0.1)

REST-first. Auth: Bearer JWT (or session cookie for web). All endpoints require authentication unless noted.

Base path: `/api/v1`

List endpoints support `?page=&limit=&sort=` plus common filters. Errors:

```json
{ "error": { "code": "NOT_FOUND", "message": "Vineyard not found" } }
```

## Auth

Dual transport: `HttpOnly; SameSite=Lax` session cookie (`vm_session`, `Secure` in production, `Path=/api`) for web browsers **and** `Authorization: Bearer <token>` fallback for API/mobile clients. Cookie-authenticated state-changing requests (`POST`/`PUT`/`PATCH`/`DELETE`) also require a matching `Origin`/`Referer` (`WEB_ORIGIN`) and `X-Requested-With: fetch`.

All `/api/v1/*` routes require auth except `GET /health`, `POST /auth/login`, `POST /auth/forgot-password`, and `POST /auth/reset-password`. Rate limiting applies to public auth routes (`429 RATE_LIMITED`) and `/api/v1`.

Writes check the authenticated user's `role`. **Operate** (`manager` | `power_user`): activities, harvests, tasks, rows. **Setup** (`power_user` only): vineyard create/PATCH, logo, calendar seed, people admin. Viewers get `403 FORBIDDEN` `{ "error": { "code": "FORBIDDEN", "message": "Your role cannot change this." } }` on writes. GETs stay any signed-in user except people admin (power_user only). Soft-deleted, disabled, or revoked (`tokenVersion` mismatch) sessions get `401 UNAUTHORIZED`.

Shipped:

| Method | Path | Description |
| --- | --- | --- |
| POST | `/auth/login` | Email + password (max 72 chars) -> sets `vm_session` cookie and returns `{ data: { token, user } }`. Public, rate-limited. Invalid credentials: `401 UNAUTHORIZED` "Invalid email or password" |
| POST | `/auth/logout` | Increments `user.tokenVersion` (revokes existing tokens) and clears `vm_session` cookie -> `{ data: { ok: true } }` |
| GET | `/auth/me` | Current user `{ id, email, displayName, role, disabledAt }` (never `passwordHash`) |
| PATCH | `/auth/me` | Own `{ displayName?, email?, currentPassword? }`. Changing `email` requires valid `currentPassword` (`401 INVALID_CREDENTIALS`). Never role/password. `409 EMAIL_TAKEN` if another live user has the email |
| GET | `/auth/me/notification-prefs` | Caller's notification preferences (`{ emailEnabled, weeklyDigest, pushEnabled, frequency, ... }`). Own prefs only |
| PATCH | `/auth/me/notification-prefs` | Partial Zod-validated update of caller's notification prefs (`weeklyDigest`, `emailEnabled`, `weatherAlerts`, `weatherAlertCategories`, `pushEnabled`, `frequency`); merges without dropping unknown keys |
| POST | `/auth/change-password` | `{ currentPassword, newPassword }` (10-72 chars). Increments `tokenVersion` (invalidates other sessions) and refreshes caller's session cookie. Wrong current: `401 INVALID_CREDENTIALS` |
| POST | `/auth/forgot-password` | Public, rate-limited. `{ email }` -> always `{ data: { ok: true } }`. Development also may include `devResetUrl`. Disabled/unknown emails still return ok and send nothing |
| POST | `/auth/reset-password` | Public, rate-limited. `{ token, newPassword }` (10-72 chars). Atomic single-use claim; increments `tokenVersion`. Invalid/expired/used/disabled account: `400 RESET_INVALID` |

Out of this slice:

| Method | Path | Description |
| --- | --- | --- |
| POST | `/auth/register` | Not shipped (no public self-serve signup) |
| POST | `/auth/refresh` | Not shipped (access token lives 7d with server-side `tokenVersion` revocation) |

## Vineyards

One working vineyard for now. `GET /vineyards` is still the list; the web uses the first row.

Shipped:

| Method | Path | Description |
| --- | --- | --- |
| GET | `/vineyards` | List (`hasLogo`, `rowLayout`, `varietyHarvestTags` on each; never `logoPath`) |
| POST | `/vineyards` | Create (name, address, timezone). `409 CONFLICT` if one already exists |
| GET | `/vineyards/{id}` | Detail |
| PATCH | `/vineyards/{id}` | Name, address, timezone, optional lat/lng, `rowLayout`, `healthThresholds`, `rainThresholdInches` (`0.1`–`3.0`, Power User), `autoRolloverEnabled` (Power User), `varietyCatalog`, `varietyHarvestTags` (`Record<string, "early" \| "mid" \| "late">`) |
| PUT | `/vineyards/{id}/logo` | Multipart field `file` (PNG/JPEG/WebP, ≤1 MB) |
| GET | `/vineyards/{id}/logo` | Image bytes. Auth required. `404` if none |
| DELETE | `/vineyards/{id}/logo` | Remove file + clear fields |

Out of this slice:

| Method | Path | Description |
| --- | --- | --- |
| DELETE | `/vineyards/{id}` | Soft-delete (future) |

## Seasons

Each vineyard has its own calendar-year seasons (`legacy | active | planned | closed`). Dormancy is derived (at least one `closed` season and no `active` season). Only `power_user` (`requireSetup`) can preview/close, reopen, or preview/start a new season (`403 FORBIDDEN` for managers and viewers). Every mutation on a closed-season task, harvest, or activity returns `409 SEASON_LOCKED`.

Shipped:

| Method | Path | Description |
| --- | --- | --- |
| GET | `/vineyards/{vid}/seasons` | List seasons (newest year first): `{ id, vineyardId, year, status, startedAt, closedAt, reopenedAt, closeVersion, reopenableUntil, hasSummary }`. Readable by all signed-in roles |
| GET | `/vineyards/{vid}/seasons/current` | Current season state: `{ dormant: false, dormantSince: null, season, lastClosedSeason, plannedSeason, automations }` or `{ dormant: true, dormantSince, season: null, lastClosedSeason, plannedSeason, automations }`, where `automations` reports `{ weatherRainCheckActive, weeklyDigestActive, weatherAlertsActive, weatherCronEnabled, digestCronEnabled, alertCronEnabled }`. Readable by all roles |
| GET | `/vineyards/{vid}/seasons/{seasonId}` | Season detail including frozen `summary` (or latest `summaryHistory` entry while reopened) and `summaryHistory`. Readable by all roles |
| GET | `/vineyards/{vid}/seasons/{seasonId}/close-preview` | Power user only. Open tasks list, harvest/work totals, health score/color, `midSeason` warning + reason, `untaggedOpenTaskCount`, and SHA-256 `previewToken`. `409 SEASON_NOT_ACTIVE` if not active |
| POST | `/vineyards/{vid}/seasons/{seasonId}/close` | Power user only. Body `{ previewToken }`. Transactional `FOR UPDATE`: dismisses live open tasks in that season, writes frozen `snapshot` + rule-based `summary`, bumps `closeVersion`, writes `season_summary_mails` intents, sets `status=closed`. Returns `409 PREVIEW_STALE` (with fresh `data`) if state changed, `409 SEASON_NOT_ACTIVE` if not active |
| POST | `/vineyards/{vid}/seasons/{seasonId}/reopen` | Power user only. Allowed within 30 days of `closedAt` and only while dormant. Moves `summary` to `summaryHistory`, clears `snapshot`/`closedAt`, sets `status=active` (dismissed tasks stay dismissed; planned-season records stay in planned season). Idempotent `200`. `409 REOPEN_WINDOW_PASSED` after 30 days; `409 NOT_DORMANT` if another season is active |
| GET | `/vineyards/{vid}/seasons/new-preview` | Power user only; dormant only (`409 NOT_DORMANT`). Returns target `year` (planned season year else last closed + 1), `plannedSeasonId`, `calendarSource` (`location` \| `fixed_fallback`), `climateSummary`, `varieties` (with non-auto-applied suggestions), and stage-grouped `tasks` with Dormant Pruning first |
| POST | `/vineyards/{vid}/seasons/new` | Power user only; dormant only (`409 NOT_DORMANT`). Body `{ year, tasks: [{ templateKey, dueDate, checked, title?, body?, relatedActivityType? }], varietyHarvestTags? }`. Promotes planned season (keeping its records) or creates active season, creates checked tasks dated at local noon in `Vineyard.timezone`. `title`/`body`/`relatedActivityType` are optional: when omitted they are resolved server-side from the fixed calendar, then from the location calendar definition (never the raw key). Unchecked keys are recorded on `Season.declinedTemplateKeys` |

Automatic calendar-year rollover (`SEASON_AUTO_ROLLOVER_ENABLED`, default **false**; per-vineyard `autoRolloverEnabled`, default **false**) runs hourly at `:05` and once on API startup. In the vineyard timezone it auto-closes an active season on/after Dec 31 23:55 when the season year has ended, unless the season was manually reopened after that cutoff, then auto-opens the next year on/after Jan 1 while dormant. Auto-close/open reuse the existing close and new-season logic with null `closedBy`/`startedBy`. If a planned season already has tasks, those tasks are kept and the default calendar is not appended. |

## Varieties

Names are `varietyCatalog`, confirmed harvest bands are `varietyHarvestTags`, and confirmed phenology profiles (bud break timing, harvest window, traits `tight_clusters | high_vigor | cold_tender`) are `varietyProfiles` on the vineyard (`PATCH /vineyards/{id}`). `Row.variety` stays a string.

Out of this slice (no Variety table):

| Method | Path | Description |
| --- | --- | --- |
| GET | `/vineyards/{vid}/varieties` | Future catalog entity |
| POST | `/vineyards/{vid}/varieties` | Future + auto-lookup |

## Rows and vines

| Method | Path | Description |
| --- | --- | --- |
| GET | `/vineyards/{vid}/rows` | List rows (length, vine count, variety, status). Optional `?deleted=only` lists soft-deleted rows ("Recently removed") |
| POST | `/vineyards/{vid}/rows` | Create row |
| PATCH | `/vineyards/{vid}/rows/{id}` | Partial update (operate). Any subset of row fields; sent fields validated; `{}` → `400 Enter at least one field` |
| GET | `/vineyards/{vid}/rows/{id}/delete-preview` | Operate (viewer `403`). `404 NOT_FOUND` if row missing or already deleted. Same helper as DELETE (`rows/row-delete.ts`). `200 { data: { rowId, code, mode: "soft"\|"hard", counts: { tasks, openTasks, harvests, activities }, openTasks: [{ id, title, dueDate, status }], message } }` |
| DELETE | `/vineyards/{vid}/rows/{id}` | Operate (viewer `403`). Option `openTasks: "keep" \| "dismiss"` via `?openTasks=` and/or JSON body (default `keep`; other values or query/body mismatch → `400 VALIDATION_ERROR`). Row with any task/harvest/activity (incl. soft-deleted): **soft** — stores `preDeleteCode` / `preDeleteStatus`, sets `deletedAt`, `status: retired`, code → `<code>__old_<id8>`; history kept. No references: **hard** delete. `dismiss` sets live `pending`/`sent` tasks on the row to `dismissed` in the same transaction (`409 SEASON_LOCKED` if any open task belongs to a closed season). Both drop the row from `rowLayout`. `200 { data: { id, mode, message, openTasks, dismissedTaskCount, counts, row? } }`; `404 NOT_FOUND` |
| POST | `/vineyards/{vid}/rows/{id}/restore` | Operate (viewer `403`). Restores a soft-deleted row (unplaced on map, status = `preDeleteStatus` else `active`). Optional `{ code }` overrides restored code; returns `409 ROW_CODE_TAKEN` if target code is in use. Hard-deleted rows return `404` |

Row delete details:

- `counts.tasks` / `harvests` / `activities` are **live only** (`deletedAt` null), matching the Tasks / Harvests / Log work pages. `counts.openTasks` = live tasks with status `pending` or `sent`.
- Soft vs hard is decided separately and **does** count soft-deleted tasks / harvests / activities, so `mode` can be `"soft"` with every count `0`.
- `openTasks[].dueDate` is `YYYY-MM-DD` in the vineyard time zone, sorted by due date.
- `message` is identical in preview and DELETE (does not depend on `openTasks`; use `dismissedTaskCount`). Hard: `Row ZZA deleted.` Soft: `Row NS5 removed. Its history (1 task, 0 harvests, 2 activities) is kept and will show as "Removed row".` Soft with only soft-deleted history (all counts 0): `Row NS5 removed. Its history is kept and will show as "Removed row".`
- Kept open tasks on a removed row stay open work: the Dashboard counts/lists them (label "Removed row"); health never scores them against a row but lists them as vineyard-level reasons (`Removed row: Overdue: …`).
| GET | `/rows/{id}/vines` | List vines |
| POST | `/rows/{id}/vines` | Add vine |
| PATCH | `/vines/{id}` | Variety, status, notes |

## Harvests

First-class harvest records (not Activities). `vineyardId` is copied from the row on create.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/harvests` | List (`?rowId=`, `?vineyardId=`, `?seasonId=current\|all\|<uuid>`, `?deleted=only`) |
| GET | `/harvests/{id}` | Detail |
| POST | `/harvests` | Create (`rowId`, date, yield, unit, notes, crew); routed to active or planned season. Automatically progresses the matching variety harvest task to `sent` (in progress) or `acknowledged` (complete) when all active rows of that variety are harvested, auto-records a `first_harvest` milestone for the variety on its first pick of the season, and returns `{ data: harvest, updatedTask?, adjustedTasks, recordedMilestone? }`. |
| PATCH | `/harvests/{id}` | Update fields (`409 SEASON_LOCKED` if closed season) |
| DELETE | `/harvests/{id}` | Soft-delete (`409 SEASON_LOCKED` if closed season) |
| POST | `/harvests/{id}/restore` | Operate. Restore soft-deleted harvest (`409 SEASON_LOCKED` if closed season) |

## Activities

Work log (not Harvests). Scope for this slice is **vineyard** or **row** only.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/vineyards/{vid}/activities` | List (`?rowId=`, `?activityType=`, `?scopeType=`, `?seasonId=current\|all\|<uuid>`, `?deleted=only`), newest first |
| POST | `/vineyards/{vid}/activities` | Create (`scopeType`, `scopeId`, `activityType`, `performedAt?`, `details`, optional `completeTaskId?`). `performedBy` is the signed-in user; routed to active or planned season. When `completeTaskId` references an open task in the active season, marks it `acknowledged`, slides downstream unlocked tasks, and returns `{ data: activity, completedTask?, adjustedTasks }`. |
| GET | `/activities/{id}` | Detail |
| PATCH | `/activities/{id}` | Operate. Edit `activityType`, `performedAt`, `scopeType` (`vineyard\|row`), `scopeId`, `details` (`source` and `performedBy` immutable; `409 SEASON_LOCKED` if closed season) |
| DELETE | `/activities/{id}` | Soft-delete (`409 SEASON_LOCKED` if closed season) |
| POST | `/activities/{id}/restore` | Operate. Restore soft-deleted activity (`409 SEASON_LOCKED` if closed season) |
| GET | `/vineyards/{vid}/activities/{id}/photo` | Any signed-in user. Serves the work-log photo (`401` when signed out). |
| POST | `/vineyards/{vid}/activities/{id}/photo` | Operate. Multipart field `file` (PNG/JPEG/WebP, ≤1 MB). Replaces any existing photo. `409 SEASON_LOCKED` on closed-season logs. |
| DELETE | `/vineyards/{vid}/activities/{id}/photo` | Operate. Removes the photo file and metadata. Soft-deleting the activity keeps the file. |

## Health and dashboard

Computed on the fly from rows, tasks, and activities. No HealthSnapshot persistence this slice. Closed-season records are ignored; dormant vineyards return `{ dormant: true, dormantSince, overall: { score: 100, color: "green", reasons: [] }, rows: ... }` with no overdue penalties.

Shipped:

| Method | Path | Description |
| --- | --- | --- |
| GET | `/vineyards/{vid}/health` | `{ data: { vineyardId, asOf, dormant?, dormantSince?, overall: { score, color, reasons }, rows: [...] } }`. Optional `?asOf=YYYY-MM-DD`. Auth required. |
| GET | `/vineyards/{vid}/metrics` | Computed health series, harvest YoY (lb), and activity counts. `?period=month\|quarter\|year` (default `year`). Optional `?asOf=YYYY-MM-DD`, `?seasonId=current\|all\|<uuid>`. Variety rollups sum rows that share `Row.variety`. No HealthSnapshot. |

Out of this slice:

| Method | Path | Description |
| --- | --- | --- |
| GET | `/rows/{id}/health` | Row + vine scores (future) |
| POST | `/vineyards/{vid}/health/recalculate` | Persist / AI pass (future) |

## Assistant

Shipped:

| Method | Path | Description |
| --- | --- | --- |
| POST | `/vineyards/{vid}/assistant/variety-lookup` | Power user only (`requireSetup`, rate-limited 30/15m). Body `{ variety }`. Queries xAI Responses API (`XAI_API_KEY`, `XAI_MODEL`, default `grok-4-1-fast` with live `web_search`) using the vineyard’s location context, cached 24h in-process. Transparently falls back to the built-in university catalog (or manual empty template) if `XAI_API_KEY` is unset or xAI is unavailable. Returns `{ data: VarietyLookupResult }` for user review before saving to `Vineyard.varietyProfiles`. |

Out of this slice:

| Method | Path | Description |
| --- | --- | --- |
| POST | `/vineyards/{vid}/assistant/analyze` | State → suggestions / rationale |
| POST | `/vineyards/{vid}/assistant/suggest-schedule` | Next maintenance window |
| GET | `/vineyards/{vid}/assistant/history` | Past interactions |

## Tasks

| Method | Path | Description |
| --- | --- | --- |
| GET | `/vineyards/{vid}/tasks` | List tasks (`?rowId=`, `?status=`, `?seasonId=current\|all\|<uuid>`, `?deleted=only`). Includes optional `stage`, `variety`, and `scheduleMeta` (`anchorType`, `dependsOnTemplateKey`, `offsetDays`, `cadenceDays`, `dateLocked`, `originalDueAt`, `lastAdjustedAt`, `lastAdjustedReason`, `sourceRule`). |
| POST | `/vineyards/{vid}/tasks` | Create task (optional `rowId`, `stage`, `variety`); routed to active or planned season |
| PATCH | `/vineyards/{vid}/tasks/{id}` | Edit fields, toggle `dateLocked`, or change status (`409 SEASON_LOCKED` if closed season). Editing `dueAt` automatically pins `scheduleMeta.dateLocked = true` unless `dateLocked: false` is sent. Transitioning to `status: "acknowledged"` automatically slides downstream unlocked cadence/dependent tasks and returns `{ data: task, adjustedTasks }`. |
| DELETE | `/vineyards/{vid}/tasks/{id}` | Soft-delete (operate). `200 { data: task }`; `404 NOT_FOUND`; `409 SEASON_LOCKED` if closed season; viewer `403`. Task `row` ref includes `deletedAt` (removed rows) |
| POST | `/vineyards/{vid}/tasks/{id}/restore` | Operate. Restore soft-deleted task (`409 SEASON_LOCKED` if closed season) |

## Notifications and schedule

Shipped:

| Method | Path | Description |
| --- | --- | --- |
| GET | `/vineyards/{vid}/schedule/preview` | Power user only. Builds an adaptive climate + variety phenology schedule preview for the active season (using 10-year Open-Meteo history or fixed fallback, plus confirmed `varietyProfiles`). Marks tasks already on the active season with `alreadyExists: true`. Refuses while dormant with `409 VINEYARD_DORMANT`. |
| POST | `/vineyards/{vid}/schedule/apply` | Power user only. Saves optional `varietyProfiles`/`varietyHarvestTags`, records unchecked keys in `Season.declinedTemplateKeys`, and creates checked non-existing tasks with `stage`, `variety`, and `scheduleMeta`. Refuses while dormant with `409 VINEYARD_DORMANT`. `{ seasonId, year, createdTaskCount, skippedExistingCount }` |
| GET | `/vineyards/{vid}/schedule/pace` | Viewer+. Evaluates live YTD GDD (base 50°F) pace vs. 10-year normal + 7-day prevailing weather rules (spray rain/wind windows, wet-spell disease pressure, post-bud frost watch, dry-spell irrigation). Persists `Season.climatePace` when active, overrides estimated milestone dates with observed field milestones when recorded, and returns reviewable `suggestedShifts` (excluding `dateLocked` tasks) and `advisories`. |
| GET | `/vineyards/{vid}/schedule/milestones` | Viewer+. Lists observed phenology milestones (`bud_break \| bloom \| veraison \| first_harvest \| dormancy`) for the active season alongside `previousYear` / `previousYearMilestones` from the most recent closed season for year-over-year comparison. |
| POST | `/vineyards/{vid}/schedule/milestones/preview` | Operate (manager+). Body `{ milestone, variety?, observedDate }`. Previews downstream unlocked open tasks that would shift when anchoring to the observed field date, with strict variety scope isolation (`409 VINEYARD_DORMANT` if dormant). |
| POST | `/vineyards/{vid}/schedule/milestones` | Operate (manager+). Body `{ milestone, variety?, observedDate, notes?, applyShifts? }`. Upserts the observed milestone on `Season.milestones` and atomically applies any approved downstream shifts without pinning `dateLocked`, returning `{ seasonId, year, milestone, milestones, adjustments }` for instant Undo. |
| DELETE | `/vineyards/{vid}/schedule/milestones/{milestoneId}` | Operate (manager+). Removes a recorded milestone from the active season (`404 NOT_FOUND` if missing). |
| POST | `/vineyards/{vid}/schedule/apply-shifts` | Operate (manager+). Applies selected weather/pace shifts `{ shifts: [{ taskId, newDueAt, reason }] }` without pinning `dateLocked`, returning `{ appliedCount, adjustments }` for instant Undo. |
| POST | `/vineyards/{vid}/schedule/undo-adjustments` | Operate (manager+). Reverts a batch of `{ taskId, previousDueAt }` auto-adjustments from a recent task completion or applied shift (`409 SEASON_LOCKED` if closed season). `{ revertedCount, revertedTaskIds }` |
| POST | `/vineyards/{vid}/schedule/seed` | Power user only. Adds missing fixed annual calendar tasks to the active season (deduped inside the transaction by `(seasonId, templateKey)`, by task-key family, and never re-adds keys in `Season.declinedTemplateKeys`). Refuses while dormant with `409 VINEYARD_DORMANT`. `{ created, skipped, tasks }` |

Out of this slice:

| Method | Path | Description |
| --- | --- | --- |
| GET | `/notifications` | Pending + recent |
| PATCH | `/notifications/{id}` | Acknowledge / dismiss |

## Weather

Location for weather and rain checks comes from the vineyard record (`lat` / `lng`, else geocode `address` and persist coordinates). Rain threshold (daily-check only): vineyard `rainThresholdInches` (default **0.5 inches**, range **0.1–3.0**) in the past rolling **24 hours** (Open-Meteo, inches). On trigger: one vineyard-scoped `watering` Activity with `source: "weather"` (idempotent per vineyard + local calendar date). No Dashboard rain-check button — automated via in-process cron at **6:15 AM America/Chicago** (`WEATHER_CRON_ENABLED`, default on) and gated per vineyard on having an **active season** (`Season.status === "active"`). Off-season checks return `skippedReason: "no_active_season"`. Live forecast/history reads (`GET /weather`, `GET /weather/history`) stay available year-round.

**Cache TTL:** `GET /weather` and `GET /weather/history` cache in-process for **15 minutes** (`weather.cache.ts`). Response includes `cached` and `cacheExpiresAt`.

**Alerts:** Open-Meteo has **no** full NWS / CAP alert feed. `alerts` is always an array (never null). Entries are **derived** frost / wind / heavy rain / snow / drought proxies from forecast (+ archive for drought), and a weak hail proxy from WMO codes 96/99. Official **tornado** (and most hail) watches/warnings are **not** available from this provider — those hazards stay empty unless a future NWS integration is added. `source` is `"derived"` today (`"nws"` / `"open-meteo"` reserved).

Errors: `404 NOT_FOUND`, `422 LOCATION_UNRESOLVED`, `502 WEATHER_UNAVAILABLE`.

Shipped:

| Method | Path | Description |
| --- | --- | --- |
| GET | `/vineyards/{vid}/weather` | Current + 7-day `daily` + `alerts`. Auth: any signed-in user (viewer+). Cached 15 min (single-flight; invalidated on location/timezone PATCH). |
| GET | `/vineyards/{vid}/weather/history` | Recent daily precip / temps / wind. `?days=1..90` (default **14**). Auth: viewer+. Cached 15 min. |
| POST | `/vineyards/{vid}/weather/daily-check` | Run rain check now (`requireOperate`). Creates watering Activity when rain ≥ the vineyard `rainThresholdInches` (default 0.5"). Idempotent same local day. Optional body `{ forceRainInches }` allowed in non-production only (`400 VALIDATION_ERROR` in prod). |

### `GET /weather` response shape (`{ data }`)

```ts
{
  vineyardId, timeZone, lat, lng, geocoded,
  provider: "open-meteo",
  fetchedAt, cached, cacheExpiresAt,
  current: {
    observedAt, tempF, feelsLikeF, humidityPct, precipInches,
    windMph, windGustMph, weatherCode, summary
  },
  daily: Array<{ // length 7
    date, tempMaxF, tempMinF, precipInches, precipProbabilityPct,
    windMphMax, weatherCode, summary
  }>,
  alerts: Array<{ // never null; may be []
    id,
    hazard: "hail" | "wind" | "tornado" | "rain" | "snow" | "frost" | "drought",
    severity: "minor" | "moderate" | "severe" | "extreme",
    title, description, startsAt, endsAt,
    source: "nws" | "open-meteo" | "derived"
  }>
}
```

### `GET /weather/history` response shape (`{ data }`)

```ts
{
  vineyardId, timeZone,
  provider: "open-meteo",
  fetchedAt, cached, cacheExpiresAt,
  days: Array<{ date, precipInches, tempMaxF, tempMinF, windMphMax }>
}
```


## Weekly digest

One email per week per eligible recipient: overdue + upcoming (7-day) open tasks, optional season pace + schedule adjustments from the past 7 days (`schedule`), weather alerts / outlook, and vineyard health. Data is built by `digest.service.ts` (`DigestData` in `digest.types.ts`); HTML/text/subject come from `digest.template.ts` (`render(data)`).

| Method | Path | Description |
| --- | --- | --- |
| GET | `/vineyards/{vid}/digest/preview` | Render this week's digest without sending. `?format=html` (default, `text/html`) \| `text` (`text/plain`) \| `json` (`{ data: { subject, digest: DigestData } }`). Subject also in `X-Digest-Subject` (URI-encoded). Auth: manager+ (viewer `403`). |
| POST | `/vineyards/{vid}/digest/send-test` | Send **one** test digest. Body `{ to? }` (defaults to the caller's email). Auth: manager+ (viewer `403`). Logged as `kind: "test"`. |

`POST /digest/send-test` responses:

| Status | Code | When |
| --- | --- | --- |
| 200 | | `{ data: { to, subject, messageId, logId, weekStart } }` |
| 400 | `RECIPIENT_LOCAL` | Recipient (explicit or default caller email) ends in `.local` (demo accounts never receive mail). |
| 400 | `RECIPIENT_NOT_ALLOWED` | `to` is not on `DIGEST_TEST_RECIPIENTS`. |
| 400 | `VALIDATION_ERROR` | `to` is not an email address. |
| 403 | `FORBIDDEN` | Viewer. |
| 404 | `NOT_FOUND` | Vineyard missing / deleted. |
| 502 | `MAIL_SEND_FAILED` | SMTP not configured or the mail server rejected the message. A `failed` DigestLog row is written. |

**Schedule:** in-process `node-cron` `30 6 * * 1` (**Mondays 6:30 AM America/Chicago**), `digest.scheduler.ts`, started from `main.ts` next to the weather cron. Enabled by default (`DIGEST_CRON_ENABLED`, set `false` to override) and strictly gated per vineyard on whether it currently has an **active season** (`Season.status === "active"`). Vineyards with no active season (dormant, planned-only, or not started) are skipped without sending or logging.

**Recipients (scheduled):** every active (not disabled, not deleted) `manager` or `power_user` account whose `notificationPrefs.emailEnabled` and `notificationPrefs.weeklyDigest` are not `false` (`weeklyDigest` missing = opted in; `emailEnabled` is the master switch). Opted-out users are not logged. `*.local` addresses are never emailed; they get a `skipped` DigestLog row. SMTP failures are logged `failed` and the run continues; `failed` rows are retried on the next run of the same week.

**DigestLog** (`digest_logs`): `id`, `vineyardId`, `userId?`, `recipientEmail`, `weekStart` (date, Monday in America/Chicago), `kind` (`scheduled` \| `test`), `status` (`sent` \| `failed` \| `skipped`), `error?`, `providerMessageId?`, `createdAt`, `sentAt?`. Partial unique index `digest_logs_scheduled_once` on `(vineyard_id, user_id, week_start) WHERE kind = 'scheduled'` blocks a second scheduled send for the same person and week (the row is claimed before sending). Test sends are not limited. Migration: `20261007214845_add_digest_log`.

**Env (`apps/api/.env`):**

| Key | Default | Meaning |
| --- | --- | --- |
| `DIGEST_CRON_ENABLED` | `true` | Enable the Monday active-season digest cron (set `false` to disable). |
| `DIGEST_TEST_RECIPIENTS` | (empty = nobody) | Comma list of addresses `send-test` may target. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | | Shared mailer (`apps/api/src/lib/mailer.ts`, also used by password reset). Port `465` = implicit TLS. `SMTP_URL` overrides host/port/user/pass. |
| `APP_URL` | `http://localhost:5173` | Links in emails. |

## Weather alerts

Daily combined emails for frost, spray-window, wet-spell, and dry-spell rules. Evaluation reuses `evaluateVineyardSchedulePace` and `deriveAlertsFromForecast`. Runs from `weather.scheduler.ts` after the daily rain check and climate-pace refresh, only when the vineyard has an active season, `WEATHER_CRON_ENABLED` is on, and `ALERT_CRON_ENABLED=true` (default **false**).

**Recipients:** active `power_user` and `manager` accounts with `emailEnabled !== false` and `weatherAlerts !== false`. Per-category toggles (`frost`, `sprayWindow`, `wetSpell`, `drySpell`) default on. Viewers never receive alerts. `*.local` addresses are never emailed. `ALERT_MAIL_MODE=test` (default) further restricts sends to `DIGEST_TEST_RECIPIENTS`.

**Dedup:** `alert_logs` plus partial unique index `alert_logs_scheduled_once` on `(vineyard_id, user_id, category, event_key) WHERE kind = 'scheduled'`. A 3-day per-category cooldown applies unless severity escalates. Multiple alerts in one daily run are combined into a single email. CTA links to `/tasks?pace=shifts`.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/vineyards/{vid}/alerts/preview` | Render the combined alert email without sending. `?format=html` (default) \| `text` \| `json`. Power User only. |
| POST | `/vineyards/{vid}/alerts/send-test` | Send **one** test alert email. Body `{ to? }`. Power User only. In `ALERT_MAIL_MODE=test`, recipient must be on `DIGEST_TEST_RECIPIENTS`. |

| Key | Default | Meaning |
| --- | --- | --- |
| `ALERT_CRON_ENABLED` | `false` | Enable daily weather-alert emails after the rain check. |
| `ALERT_MAIL_MODE` | `test` | `test` = allowlist only; `live` = opted-in Managers & Power Users. |

## Offline sync

| Method | Path | Description |
| --- | --- | --- |
| POST | `/sync/push` | Client pushes offline-created activities |
| GET | `/sync/pull` | Changes since cursor |

## Users (power user)

Shipped. All four routes: `requireAuth` + `requireSetup` + vineyard exists. No outbound email. No membership table â€” role lives on `User`.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/vineyards/{vid}/users` | List people (`deletedAt` null, including disabled). `{ data: PublicUser[] }`. Sort: role then displayName. Optional `?includeDeleted=1` |
| POST | `/vineyards/{vid}/users` | Invite `{ email, displayName, role }`. Response once: `{ data: { user, temporaryPassword } }`. Live email â†’ `409 USER_EXISTS`. Soft-deleted email is restored with a new temp password |
| PATCH | `/vineyards/{vid}/users/{uid}` | `{ role?, disabled?, displayName? }`. `disabled: true` sets `disabledAt`. Cannot change self, owner, or the last enabled power user |
| DELETE | `/vineyards/{vid}/users/{uid}` | Soft-delete (`deletedAt` + `disabledAt`). Same guards as PATCH. `{ data: { ok: true } }` |

`PublicUser` is `{ id, email, displayName, role, disabledAt }`. Never `passwordHash`. Temporary password is never echoed on GET/PATCH.
