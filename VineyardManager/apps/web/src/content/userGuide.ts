export type UserGuideSection = {
  id: string;
  title: string;
  audience: string;
  paragraphs: string[];
  bullets?: string[];
};

export type UserGuideFaq = {
  id: string;
  question: string;
  answer: string;
};

export const USER_GUIDE_PDF_HREF = "/help/vineyard-manager-user-guide.pdf";

export const USER_GUIDE_SECTIONS: UserGuideSection[] = [
  {
    id: "sign-in",
    title: "Sign in and account settings",
    audience: "Power User and Manager",
    paragraphs: [
      "Sign in with the email and temporary password from your Power User, then set a personal password of at least 10 characters in Settings.",
    ],
    bullets: [
      "Update your display name or email. Changing email requires your current password.",
      "Change password signs out other active sessions.",
      "Weekly digest and weather alert emails can be turned on or off in Settings. Viewers do not receive those emails.",
      "Forgot password on the sign-in screen sends a reset link. Disabled accounts cannot sign in until a Power User re-enables them.",
    ],
  },
  {
    id: "dashboard",
    title: "Dashboard, health map, and weather",
    audience: "All roles",
    paragraphs: [
      "The home screen shows vineyard-wide health, frost and rain alerts, season pace, and due tasks. Open the map and tap a row to inspect reasons or, if you can operate, use the one-tap row sheet.",
    ],
    bullets: [
      "Health bands: Green 80–100, Yellow 70–79, Orange 60–69, Red below 60.",
      "Weather comes from Open-Meteo: live temperature, 7-day forecast, derived frost or rain alerts, and a Recent rainfall list for the last 21 days.",
      "On a phone, tap a map row to open the bottom sheet with Log Work, Log Harvest, Complete Due Task, and Record Milestone.",
    ],
  },
  {
    id: "setup",
    title: "Setup: identity, map, varieties, and seasons",
    audience: "Power User edits; Managers and Viewers can read",
    paragraphs: [
      "Setup holds the property address and timezone, row layout, grape varieties, health cutoffs, rain threshold, seasons, and people.",
    ],
    bullets: [
      "Address and timezone drive weather, the daily rain check, and climate-based calendars.",
      "Power Users can set the rain threshold (0.1–3.0 inches). When the daily check finds at least that much rain, a watering log is created automatically.",
      "Look up a variety, confirm traits, then build or review the season schedule.",
      "Close season dismisses remaining open tasks, freezes a summary, and write-locks closed records. Reopen is available for 30 days.",
      "A Power User can turn on automatic calendar-year rollover in Setup. When the server flag is also on, the season closes at 11:55 PM on December 31 and the next year starts on January 1 in the vineyard timezone.",
    ],
  },
  {
    id: "rows-tasks",
    title: "Rows, tasks, and milestones",
    audience: "Power User and Manager",
    paragraphs: [
      "Rows keep code, variety, length, vine count, and status. Tasks can be viewed as a 6-stage timeline or a filterable list.",
    ],
    bullets: [
      "Pin a date so weather pace or milestone shifts never move that task.",
      "Record observed bud break, bloom, veraison, or first harvest to shift downstream work.",
      "Suggested schedule shifts are reviewable. Nothing moves until a manager applies them.",
    ],
  },
  {
    id: "log-work",
    title: "Log work, photos, and harvests",
    audience: "Power User and Manager",
    paragraphs: [
      "Log daily field work and harvest yields. Matching open tasks can be marked complete from the work-log form.",
    ],
    bullets: [
      "Attach one field photo to any work log. Health observations feature the photo prominently.",
      "Photos are resized on the phone before upload. Tap a thumbnail to view full size.",
      "The first harvest of each variety records a first_harvest milestone.",
    ],
  },
  {
    id: "metrics",
    title: "Metrics and year-over-year trends",
    audience: "All roles",
    paragraphs: [
      "Metrics shows health over time, harvest yield, and work by type. Switch Month, Quarter, or Year, and view the whole vineyard, one row, or one variety.",
    ],
    bullets: [
      "Work by type notes rain-logged watering separately from manual watering.",
      "During dormancy, health scoring pauses until the next season starts.",
    ],
  },
  {
    id: "v140",
    title: "What’s new in v1.4.0",
    audience: "All roles",
    paragraphs: [
      "This release adds phone install, faster field actions, photo notes, a configurable rain threshold, and weather alert emails.",
    ],
    bullets: [
      "Install Abide Vine on a phone from the browser’s Add to Home Screen or Install app action.",
      "Use the phone bottom bar for Dashboard, Tasks, Log Work, Harvests, and More.",
      "Tap a map row for the one-tap action sheet.",
      "Add a field photo when logging work.",
      "Power Users can change the rain threshold in Setup.",
      "Managers and Power Users can opt into frost, spray-window, wet-spell, and dry-spell alert emails in Settings.",
      "In production, the daily weather check and weekly digest run only while a season is active, and they are enabled.",
    ],
  },
];

export const USER_GUIDE_FAQ: UserGuideFaq[] = [
  {
    id: "why-yellow-red",
    question: "Why is a row yellow or red?",
    answer:
      "Health scores start at 100 and drop for overdue tasks, missing watering, missing pest or weed work, and recent observations. Yellow is 70–79, orange is 60–69, and red is below 60. Open the row to read the plain-language reasons.",
  },
  {
    id: "close-season",
    question: "What happens when you close a season?",
    answer:
      "A Power User closes the season. Remaining open tasks are dismissed, a summary is frozen, the Season Summary email is prepared, and closed-season records become read-only. The season can be reopened within 30 days. If automatic calendar-year rollover is enabled, Vineyard Manager can also close the season at 11:55 PM on December 31 and start the next year on January 1.",
  },
  {
    id: "digest-missing",
    question: "Why didn’t the weekly digest send?",
    answer:
      "The digest sends only while a season is active, and only to Managers and Power Users who have weekly digest email turned on. Viewers never receive it. Demo *.local addresses are never emailed. If the season is closed or not started, the Monday send is skipped.",
  },
  {
    id: "invite",
    question: "How do I invite someone?",
    answer:
      "A Power User opens Setup → People, enters the person’s name, email, and role, and shares the temporary password. The new user signs in and sets a personal password in Settings.",
  },
  {
    id: "suggested-shifts",
    question: "What do suggested schedule shifts do?",
    answer:
      "Weather pace and the 7-day forecast can suggest moving unlocked tasks. Open Tasks, review the suggested shifts, and apply only the ones you want. Pinned dates stay put.",
  },
  {
    id: "rain-watering",
    question: "Why was rain logged as watering?",
    answer:
      "The daily rain check looks at the past 24 hours. If rainfall meets the vineyard rain threshold, Vineyard Manager logs one vineyard-wide watering marked Auto: rain X in. You can change the threshold in Setup.",
  },
  {
    id: "rainfall-recorded",
    question: "How does rainfall get recorded?",
    answer:
      "Each morning at 6:15 AM Central Time, Vineyard Manager checks Open-Meteo for the vineyard location. If rainfall in the past 24 hours meets the rain threshold set in Setup, it logs one automatic watering. That daily check runs only while a season is active and pauses while the vineyard is Dormant. Recent rainfall on the Dashboard weather panel and Metrics page shows daily inches and marks days that met the threshold.",
  },
  {
    id: "install-phone",
    question: "How do I install Abide Vine on a phone?",
    answer:
      "Open the site in the phone browser, then use Add to Home Screen on iPhone or Install app on Android. After install, the phone bottom bar opens Dashboard, Tasks, Log Work, Harvests, and More.",
  },
];
