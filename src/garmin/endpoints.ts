/**
 * Garmin Connect Personal API paths, taken from Garmin's own reference client
 * (github.com/garmin/connect-personal-api-python). All are GET requests on
 * https://personal.connectapi.garmin.com with `Authorization: Bearer <token>`.
 */
export const TOKEN_PATH = "/personalapitoken-service/personal-api/personal-api-key/token";

export const PATHS = {
  /** Query: start, limit (1..100), startDate, endDate (YYYY-MM-DD). */
  activitySearch: "/activitylist-service/activities/search/activities",
  /** Original activity file as a ZIP that holds the FIT file. */
  activityDownload: (activityId: number | string) => `/download-service/files/activity/${activityId}`,
  /** Query: startDate, endDate. */
  sleepSummaries: "/sleep-service/sleep/dailySleepSummariesByDate",
  /** Path: start and end date. */
  hrvSummaries: (from: string, to: string) => `/hrv-service/hrv/daily/${from}/${to}`,
  /** Query: startDate, endDate. */
  bodyBatteryDaily: "/wellness-service/wellness/bodyBattery/reports/daily",
  /** Query: startDate, endDate. Steps, calories, resting HR, intensity minutes, stress, hydration. */
  dailySummaries: "/usersummary-service/v2/dailysummaries",
  /** Path: start and end date; query includeAll=true. Weigh-ins and body composition (weights in grams). */
  weightRange: (from: string, to: string) => `/weight-service/weight/range/${from}/${to}`,
  /** Path: start and end date. */
  wellnessActivities: (from: string, to: string) => `/wellnessactivity-service/activity/summary/range/${from}/${to}`,
  /** Query: date. Full night: stages, respiration, SpO2, restlessness. */
  sleepDetail: "/sleep-service/sleep/dailySleep",
  /** Path: date. */
  fitnessAge: (date: string) => `/fitnessage-service/fitnessage/v2/${date}`,
  /** Path: date. */
  spo2: (date: string) => `/wellness-service/wellness/daily/spo2acclimation/${date}`,
  heartRateZones: "/biometric-service/heartRateZones/v2",
  userProfileSettings: "/userprofile-service/userprofile/settings",
  /** Full activity record (laps, training load, more metrics than the search list). */
  activityDetail: (activityId: number | string) => `/activity-service/activity/${activityId}`,
} as const;

/**
 * Largest date range per call. Garmin publishes no limits; these follow the
 * reference clients (sleep and Body Battery: 31 days). HRV and activities have
 * no documented cap, so they use the same 31-day window to stay conservative.
 */
export const MAX_WINDOW_DAYS = {
  activities: 31,
  sleep: 31,
  hrv: 31,
  body_battery: 31,
} as const;

/** Page size for activity search (API allows 1..100). */
export const ACTIVITY_PAGE_SIZE = 100;
