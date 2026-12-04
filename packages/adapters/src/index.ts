export * from "./schema.ts";
export { inferCameraKind, youtubeVideoId } from "./camera-kind.ts";
export {
  AdapterValidationError,
  defineAdapter,
  sourceUrls,
  validateStatus,
  type AdapterContext,
  type AdapterSource,
  type Coverage,
  type CustomAdapterDefinition,
  type HtmlAdapterDefinition,
  type JsonAdapterDefinition,
  type MultiJsonAdapterDefinition,
  type ParsedLift,
  type ParsedSnowReport,
  type ParsedStatus,
  type ParsedTrail,
  type ResortAdapter,
  type ValidationStage,
} from "./define.ts";
export {
  createHttpClient,
  fetchHtml,
  fetchJson,
  fetchText,
  http,
  HttpError,
  HttpTimeoutError,
  USER_AGENT,
  type HttpClient,
  type HttpClientOptions,
  type RequestOptions,
} from "./http.ts";
export { cleanText, loadHtml, type CheerioAPI } from "./html.ts";
export { inchesToCm, toDifficulty, toLiftStatus, toTrailStatus } from "./normalize.ts";
export {
  DUE_TOLERANCE_MS,
  isDue,
  isOperatingHours,
  isStale,
  localHour,
  OPERATING_HOURS,
  POLL_INTERVAL_MINUTES,
  pollIntervalMinutes,
  STALE_AFTER_MINUTES,
} from "./schedule.ts";
export {
  ADAPTER_TIMEOUT_MS,
  countStatus,
  errorMessage,
  runAdapter,
  runAdapters,
  type AdapterCounts,
  type AdapterOutcome,
  type RunAdapterOptions,
} from "./runner.ts";
export { localTimeToIso, localWeekday } from "./time.ts";
export { OVERRIDE_SLUGS, overridesFor } from "./overrides.ts";
export { ADAPTERS, getAdapter, hasAdapter, nullAdapter } from "./registry.ts";
