import { ROUTER_SCHEMAS } from "../generated/router-schemas.ts";
import { CliError, ExitCode } from "../lib/errors.ts";
import { ApiError } from "./errors.ts";
import type {
  Account,
  ApiErrorBody,
  Asset,
  Balance,
  CancelResponse,
  Catalog,
  CatalogModel,
  Estimate,
  Job,
  JobEvents,
  JobList,
  JobState,
  MusicRouterModel,
  ResultResponse,
  StatusResponse,
  SubmitResponse,
  TtsRouterModel,
  UploadTarget,
  UsageRow,
  VoiceList,
  Workspace,
  WorkspaceList,
} from "./types.ts";

export type Router = "image" | "video" | "3d" | "tts" | "music" | "remix" | "remix-restyle" | "director";

export const ROUTER_ENDPOINTS: Readonly<Record<Router, string>> = {
  image: "/v1/image-router/generate",
  video: "/v1/video-router/generate",
  "3d": "/v1/3d",
  tts: "/v1/tts-router/generate",
  music: "/v1/music-router/generate",
  remix: "/v1/sume/remix/motion-transfer/v1.0",
  "remix-restyle": "/v1/sume/remix/restyle/v1.0",
  director: "/v1/sume/director-studio/1.0",
};

const USD_PER_CREDIT = 0.016;

function companyForAudioModel(id: string): { slug: string; name: string } {
  if (id.startsWith("sonic-")) return { slug: "cartesia", name: "Sonic" };
  if (id.startsWith("eleven")) return { slug: "elevenlabs", name: "ElevenLabs" };
  if (id.startsWith("minimax-")) return { slug: "minimax", name: "MiniMax" };
  if (id.startsWith("gemini-") || id.startsWith("lyria-")) return { slug: "google", name: "Google" };
  if (id.startsWith("qwen")) return { slug: "alibaba", name: "Qwen" };
  if (id.startsWith("seed-")) return { slug: "bytedance", name: "ByteDance" };
  if (id.startsWith("inworld-")) return { slug: "inworld", name: "Inworld" };
  if (id.startsWith("stable-audio")) return { slug: "stability", name: "Stability AI" };
  if (id.startsWith("ace-step")) return { slug: "ace-step", name: "ACE-Step" };
  return { slug: "sume", name: "Sume" };
}

function mapTtsModel(m: TtsRouterModel): CatalogModel {
  const perSecond = m.pricing.basis === "per_second";
  const credits = perSecond ? (m.pricing.credits_per_second ?? 0) : (m.pricing.credits_per_1000_characters ?? 0);
  const usd = credits * USD_PER_CREDIT;
  const caps: Record<string, unknown> = {
    ...(m.capabilities ?? {}),
    ...(m.voice_family ? { voice_family: m.voice_family } : {}),
  };
  const modes = caps.scene_audio
    ? ["text-to-audio"]
    : caps.voice_clone
      ? ["voice-clone", "text-to-speech"]
      : ["text-to-speech"];
  return {
    id: m.id,
    slug: m.id,
    name: m.name,
    kind: "tts",
    modes,
    company: companyForAudioModel(m.id),
    pricing: {
      currency: "USD",
      unit: perSecond ? "second" : "1k chars",
      from_usd: usd.toFixed(4),
      from_usd_micros: Math.round(usd * 1e6),
      qualifier: "from",
    },
    capabilities: caps,
    constraints: m.constraints ?? [],
  };
}

function mapMusicModel(m: MusicRouterModel): CatalogModel {
  const usdStr = m.pricing.usd_per_audio ?? m.pricing.usd_per_minute ?? "0.0000";
  const usdNum = Number(usdStr);
  const unit = m.pricing.basis === "per_minute" && !m.pricing.usd_per_audio ? "minute" : "track";
  return {
    id: m.id,
    slug: m.id,
    name: m.name,
    kind: "music",
    modes: ["text-to-music"],
    company: companyForAudioModel(m.id),
    pricing: {
      currency: "USD",
      unit,
      from_usd: usdStr,
      from_usd_micros: Number.isFinite(usdNum) ? Math.round(usdNum * 1e6) : 0,
      qualifier: "from",
    },
    capabilities: m.capabilities ?? {},
    constraints: m.constraints ?? [],
  };
}

/** Fallback audio catalog built from the vendored OpenAPI enums, for offline or unauthenticated discovery. */
export function vendoredAudioModels(): CatalogModel[] {
  const ttsIds: readonly string[] = ROUTER_SCHEMAS.tts.fields.model.enum ?? [];
  const musicIds: readonly string[] = ROUTER_SCHEMAS.music.fields.model.enum ?? [];
  const tts: CatalogModel[] = ttsIds.map((id) => ({
    id,
    slug: id,
    name: id,
    kind: "tts",
    modes:
      id === "seed-audio-1.5"
        ? ["text-to-audio"]
        : id === "qwen3-tts-voice-clone"
          ? ["voice-clone", "text-to-speech"]
          : ["text-to-speech"],
    company: companyForAudioModel(id),
    pricing: {
      currency: "USD",
      unit: id === "seed-audio-1.5" ? "second" : "1k chars",
      from_usd: "0.0000",
      from_usd_micros: 0,
    },
    capabilities: {
      ...(id === "qwen3-tts-voice-clone" ? { voice_clone: true } : {}),
      ...(id === "seed-audio-1.5" ? { scene_audio: true } : {}),
    },
    constraints: ["Sign in (`sume login`) or set SUME_API_KEY to load live pricing and capabilities."],
  }));
  const music: CatalogModel[] = musicIds.map((id) => ({
    id,
    slug: id,
    name: id,
    kind: "music",
    modes: ["text-to-music"],
    company: companyForAudioModel(id),
    pricing: { currency: "USD", unit: "track", from_usd: "0.0000", from_usd_micros: 0 },
    capabilities: {},
    constraints: ["Sign in (`sume login`) or set SUME_API_KEY to load live pricing and capabilities."],
  }));
  return [...tts, ...music];
}

export interface RequestInfo {
  method: string;
  url: string;
  attempt: number;
}

export interface ResponseInfo extends RequestInfo {
  status: number;
  requestId: string | undefined;
  ms: number;
}

export interface Credential {
  token(signal?: AbortSignal): Promise<string>;
  refreshAfterRejection(rejected: string, signal?: AbortSignal): Promise<string | undefined>;
}

export interface ClientOptions {
  baseUrl: string;
  apiKey?: string | undefined;
  credential?: Credential | undefined;
  userAgent: string;
  /** Retries after the first attempt, for retry-safe requests. */
  maxRetries?: number;
  /** Per-attempt timeout. */
  timeoutMs?: number;
  fetch?: typeof globalThis.fetch;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  onRequest?: (info: RequestInfo) => void;
  onResponse?: (info: ResponseInfo) => void;
}

export interface RequestOptions {
  query?: Record<string, string | number | undefined>;
  /** Per-attempt timeout for this request, overriding the client's. */
  timeoutMs?: number;
  body?: unknown;
  /** `none` never sends the key, `optional` sends it when there is one. */
  auth?: "required" | "optional" | "none";
  idempotencyKey?: string | undefined;
  /** Defaults to true for GET, and for POST only with an idempotency key. */
  retry?: boolean;
  envelope?: "data" | "none";
  signal?: AbortSignal | undefined;
}

export interface ApiResponse<T> {
  data: T;
  raw: unknown;
  status: number;
  requestId: string | undefined;
  headers: Headers;
}

const RETRY_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
const MAX_RETRY_DELAY_MS = 30_000;

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * A thin client for the Sume API. It owns the parts every call shares:
 * the key, the `data`/`error` envelopes, request ids, and retrying what is
 * safe to retry (reads, and submits that carry an `Idempotency-Key`).
 */
export class SumeClient {
  readonly baseUrl: string;
  readonly hasKey: boolean;
  readonly #apiKey: string | undefined;
  readonly #credential: Credential | undefined;
  readonly #userAgent: string;
  readonly #maxRetries: number;
  readonly #timeoutMs: number;
  readonly #fetch: typeof globalThis.fetch;
  readonly #sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  readonly #onRequest: ((info: RequestInfo) => void) | undefined;
  readonly #onResponse: ((info: ResponseInfo) => void) | undefined;

  constructor(options: ClientOptions) {
    this.baseUrl = normalizeBaseUrl(options.baseUrl);
    this.#apiKey = checkKey(options.apiKey);
    this.#credential = this.#apiKey ? undefined : options.credential;
    this.hasKey = this.#apiKey !== undefined || this.#credential !== undefined;
    this.#userAgent = options.userAgent;
    this.#maxRetries = options.maxRetries ?? 3;
    this.#timeoutMs = options.timeoutMs ?? 60_000;
    this.#fetch = options.fetch ?? globalThis.fetch;
    this.#sleep = options.sleep ?? sleep;
    this.#onRequest = options.onRequest;
    this.#onResponse = options.onResponse;
  }

  // Models and prices (public catalog + authenticated audio routers).

  async listModels(signal?: AbortSignal, options: { includeVendoredAudio?: boolean } = {}): Promise<CatalogModel[]> {
    const [catalogRes, ttsModels, musicModels] = await Promise.all([
      this.request<Catalog>("GET", "/v1/open/catalog", { auth: "optional", signal }),
      this.hasKey ? this.listTtsModels(signal).catch(() => []) : Promise.resolve([]),
      this.hasKey ? this.listMusicModels(signal).catch(() => []) : Promise.resolve([]),
    ]);
    const combined = [...catalogRes.data.models];
    const seen = new Set(combined.map((m) => m.id));
    for (const model of [...ttsModels, ...musicModels]) {
      if (!seen.has(model.id)) {
        seen.add(model.id);
        combined.push(model);
      }
    }
    if (options.includeVendoredAudio && ttsModels.length === 0 && musicModels.length === 0) {
      for (const model of vendoredAudioModels()) {
        if (!seen.has(model.id)) {
          seen.add(model.id);
          combined.push(model);
        }
      }
    }
    return combined;
  }

  async listTtsModels(signal?: AbortSignal): Promise<CatalogModel[]> {
    const res = await this.request<{ models: TtsRouterModel[] }>("GET", "/v1/tts-router/models", { signal });
    return res.data.models.map(mapTtsModel);
  }

  async listMusicModels(signal?: AbortSignal): Promise<CatalogModel[]> {
    const res = await this.request<{ models: MusicRouterModel[] }>("GET", "/v1/music-router/models", { signal });
    return res.data.models.map(mapMusicModel);
  }

  async listVoices(family: string, signal?: AbortSignal): Promise<VoiceList> {
    const res = await this.request<VoiceList>("GET", "/v1/tts-router/voices", { query: { family }, signal });
    return res.data;
  }

  async getModel(id: string, signal?: AbortSignal): Promise<CatalogModel> {
    try {
      const res = await this.request<CatalogModel>("GET", `/v1/open/catalog/${encodeURIComponent(id)}`, {
        auth: "optional",
        signal,
      });
      return res.data;
    } catch (error) {
      if (!(error instanceof ApiError) || (error.status !== 404 && error.apiCode !== "model_not_found")) throw error;
      const fallback = vendoredAudioModels().find((m) => m.id === id);
      if (this.hasKey) {
        if (!fallback || fallback.kind === "tts") {
          const tts = await this.request<{ model: TtsRouterModel }>(
            "GET",
            `/v1/tts-router/models/${encodeURIComponent(id)}`,
            { signal },
          ).catch(() => undefined);
          if (tts?.data.model) return mapTtsModel(tts.data.model);
        }
        if (!fallback || fallback.kind === "music") {
          const music = await this.request<{ model: MusicRouterModel }>(
            "GET",
            `/v1/music-router/models/${encodeURIComponent(id)}`,
            { signal },
          ).catch(() => undefined);
          if (music?.data.model) return mapMusicModel(music.data.model);
        }
      }
      if (fallback) return fallback;
      throw error;
    }
  }

  async estimate(
    model: string,
    input: Record<string, unknown>,
    signal?: AbortSignal,
    router?: Router,
  ): Promise<Estimate> {
    if (router === "tts" || router === "music") {
      const res = await this.request<{
        dry_run: boolean;
        model: string;
        routed_model?: string;
        usage: { usd: string; usd_micros: number };
      }>("POST", ROUTER_ENDPOINTS[router], {
        query: { dry_run: "true" },
        body: { ...input, model },
        retry: true,
        signal,
      });
      return {
        model: res.data.model ?? model,
        currency: "USD",
        usd: res.data.usage.usd,
        usd_micros: res.data.usage.usd_micros,
        ...(res.data.routed_model ? { route: res.data.routed_model } : {}),
        billing: { unit: "usd_micros", quantity: 1 },
      };
    }
    const res = await this.request<Estimate>("POST", "/v1/open/estimate", {
      auth: "optional",
      body: { model, input },
      retry: true,
      signal,
    });
    return res.data;
  }

  // Generation.

  async generate(
    target: Router | string,
    body: Record<string, unknown>,
    idempotencyKey: string,
    signal?: AbortSignal,
  ): Promise<ApiResponse<SubmitResponse>> {
    const path = target.startsWith("/") ? target : ROUTER_ENDPOINTS[target as Router];
    return this.request<SubmitResponse>("POST", path, {
      body,
      idempotencyKey,
      signal,
    });
  }

  // Jobs.

  async getStatus(id: string, signal?: AbortSignal): Promise<ApiResponse<StatusResponse>> {
    // Short: a status read that hangs should be retried, not waited out.
    const res = await this.request<StatusResponse>("GET", `/v1/jobs/${encodeURIComponent(id)}/status`, {
      signal,
      timeoutMs: 20_000,
    });
    return { ...res, data: normalizeStatus(res.data) };
  }

  async getJob(id: string, signal?: AbortSignal): Promise<Job> {
    return (await this.request<{ job: Job }>("GET", `/v1/jobs/${encodeURIComponent(id)}`, { signal })).data.job;
  }

  async getResult(id: string, signal?: AbortSignal): Promise<ResultResponse> {
    return (await this.request<ResultResponse>("GET", `/v1/jobs/${encodeURIComponent(id)}/result`, { signal })).data;
  }

  async listJobs(
    query: { limit?: number; status?: string; type?: string; starting_after?: string },
    signal?: AbortSignal,
  ): Promise<JobList> {
    return (await this.request<JobList>("GET", "/v1/jobs", { query, signal })).data;
  }

  async cancelJob(id: string, signal?: AbortSignal): Promise<CancelResponse> {
    // Canceling twice is harmless, so a retry is safe.
    return (
      await this.request<CancelResponse>("POST", `/v1/jobs/${encodeURIComponent(id)}/cancel`, {
        retry: true,
        signal,
      })
    ).data;
  }

  async listEvents(id: string, limit?: number, signal?: AbortSignal): Promise<JobEvents> {
    return (
      await this.request<JobEvents>("GET", `/v1/jobs/${encodeURIComponent(id)}/events`, {
        query: { limit },
        signal,
      })
    ).data;
  }

  // Account.

  async getAccount(signal?: AbortSignal): Promise<Account> {
    return (await this.request<{ account: Account }>("GET", "/v1/me", { signal })).data.account;
  }

  async getBalance(signal?: AbortSignal): Promise<Balance> {
    return (await this.request<{ balance: Balance }>("GET", "/v1/balance", { signal })).data.balance;
  }

  async listUsage(
    limit: number | undefined,
    signal?: AbortSignal,
    filter: { job_id?: string } = {},
  ): Promise<{ usage: UsageRow[]; limit?: number }> {
    return (
      await this.request<{ usage: UsageRow[]; limit?: number }>("GET", "/v1/usage", {
        query: { limit, ...filter },
        signal,
      })
    ).data;
  }

  async listWorkspaces(signal?: AbortSignal): Promise<WorkspaceList> {
    return (await this.request<Workspace[]>("GET", "/v1/workspaces", { signal })).raw as WorkspaceList;
  }

  async selectWorkspace(
    workspaceId: string,
    signal?: AbortSignal,
  ): Promise<{ workspace: Workspace; previous_workspace_id: string }> {
    const res = await this.request<{ workspace: Workspace; previous_workspace_id: string }>(
      "POST",
      "/v1/workspaces/select",
      { body: { workspace_id: workspaceId }, retry: true, signal, envelope: "none" },
    );
    return res.data;
  }

  // Direct upload.

  async createUpload(
    params: { content_type: string; size_bytes: number; filename?: string },
    signal?: AbortSignal,
  ): Promise<UploadTarget> {
    // Creating an upload target costs nothing; a retry at worst leaves an unused pending asset.
    return (await this.request<UploadTarget>("POST", "/v1/assets/upload-url", { body: params, retry: true, signal }))
      .data;
  }

  async completeUpload(id: string, sizeBytes: number, signal?: AbortSignal): Promise<Asset> {
    const res = await this.request<{ asset: Asset }>("POST", `/v1/assets/${encodeURIComponent(id)}/complete`, {
      body: { size_bytes: sizeBytes },
      retry: true,
      signal,
    });
    return res.data.asset;
  }

  // Transport.

  url(path: string, query?: RequestOptions["query"]): string {
    const url = new URL(`${this.baseUrl}${path}`);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined && value !== "") url.searchParams.set(key, String(value));
    }
    return url.toString();
  }

  /** Throws the "no key" error when there is no key: for commands that will need one, before any work. */
  requireKey(): void {
    if (this.hasKey) return;
    throw new CliError("No API key or Sume sign-in. Set SUME_API_KEY, put it in ./.env, or run `sume login`.", {
      exitCode: ExitCode.Auth,
      code: "missing_api_key",
      hint: "A person signs in once with `sume login`, or makes a key at https://www.sume.com/dashboard/api-keys.",
    });
  }

  async request<T>(method: "GET" | "POST", path: string, options: RequestOptions = {}): Promise<ApiResponse<T>> {
    const auth = options.auth ?? "required";
    if (auth === "required") this.requireKey();
    const url = this.url(path, options.query);
    const headers: Record<string, string> = {
      accept: "application/json",
      "user-agent": this.#userAgent,
    };
    let bearer: string | undefined = auth === "none" ? undefined : this.#apiKey;
    if (auth !== "none" && !bearer && this.#credential) {
      bearer =
        auth === "optional"
          ? await this.#credential.token(options.signal).catch(() => undefined)
          : await this.#credential.token(options.signal);
    }
    if (bearer) headers.authorization = `Bearer ${bearer}`;
    let refreshed = false;
    if (options.idempotencyKey) headers["idempotency-key"] = options.idempotencyKey;
    let body: string | undefined;
    if (options.body !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(options.body);
    }
    const retry = options.retry ?? (method === "GET" || options.idempotencyKey !== undefined);
    const attempts = retry ? this.#maxRetries + 1 : 1;

    for (let attempt = 1; ; attempt++) {
      this.#onRequest?.({ method, url, attempt });
      const started = performance.now();
      let response: Response;
      try {
        response = await this.#fetch(url, {
          method,
          headers,
          body: body ?? null,
          signal: withTimeout(options.signal, options.timeoutMs ?? this.#timeoutMs),
        });
      } catch (error) {
        if (options.signal?.aborted) throw options.signal.reason;
        if (attempt < attempts) {
          await this.#sleep(backoffMs(attempt), options.signal);
          continue;
        }
        throw networkError(url, error, attempt);
      }
      const requestId = response.headers.get("x-sume-request-id") ?? undefined;
      this.#onResponse?.({
        method,
        url,
        attempt,
        status: response.status,
        requestId,
        ms: Math.round(performance.now() - started),
      });
      // The connection can also drop, or time out, after the headers: that is a
      // network failure like any other, not a crash.
      let text: string;
      try {
        text = await response.text();
      } catch (error) {
        if (options.signal?.aborted) throw options.signal.reason;
        if (attempt < attempts) {
          await this.#sleep(backoffMs(attempt), options.signal);
          continue;
        }
        throw networkError(url, error, attempt);
      }
      const json = parseJson(text);

      if (response.ok) {
        if (options.envelope === "none" && json && typeof json === "object") {
          return { data: json as T, raw: json, status: response.status, requestId, headers: response.headers };
        }
        const envelope = json as { data?: T } | undefined;
        if (!envelope || typeof envelope !== "object" || !("data" in envelope)) {
          throw new CliError(`Unexpected response from ${method} ${path} (${response.status}).`, {
            code: "unexpected_response",
            hint: requestId ? `Request id: ${requestId}` : undefined,
          });
        }
        return { data: envelope.data as T, raw: json, status: response.status, requestId, headers: response.headers };
      }

      const errorBody = toErrorBody(json, response.status, text, new URL(url).host);
      if (response.status === 401 && this.#credential && bearer && !refreshed) {
        refreshed = true;
        const next = await this.#credential.refreshAfterRejection(bearer, options.signal);
        if (next) {
          bearer = next;
          headers.authorization = `Bearer ${bearer}`;
          attempt--;
          continue;
        }
      }
      if (attempt < attempts && RETRY_STATUSES.has(response.status) && errorBody.code !== "concurrency_limit_reached") {
        const after = retryAfterMs(response.headers, errorBody);
        await this.#sleep(after ?? backoffMs(attempt), options.signal);
        continue;
      }
      // Say so when the answer held through retries: it is not a blip.
      if (attempt > 1) errorBody.message = `${errorBody.message.replace(/\.$/u, "")} (tried ${attempt} times).`;
      throw new ApiError(response.status, errorBody, requestId, this.baseUrl);
    }
  }
}

const QUEUE_STATES: Record<string, JobState> = {
  IN_QUEUE: "queued",
  QUEUED: "queued",
  IN_PROGRESS: "processing",
  PROCESSING: "processing",
  COMPLETED: "completed",
  FAILED: "failed",
  CANCELED: "canceled",
  CANCELLED: "canceled",
};
const TERMINAL: ReadonlySet<string> = new Set(["completed", "failed", "canceled"]);

/**
 * `sume_status` and `terminal` drive the wait. Should a read ever lack them,
 * they follow from the queue-style `status`, so the wait neither stops early
 * nor runs to its timeout on a finished job.
 */
export function normalizeStatus(status: StatusResponse): StatusResponse {
  const state = status.sume_status ?? QUEUE_STATES[String(status.status ?? "").toUpperCase()];
  if (!state) return status;
  return { ...status, sume_status: state, terminal: status.terminal ?? TERMINAL.has(state) };
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * `https://api.sume.com/v1/` → `https://api.sume.com`. Plain http is
 * allowed for local test servers only: anywhere else it would send the key
 * across the network in the clear.
 */
export function normalizeBaseUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new CliError(`Not a URL: ${raw}`, { exitCode: ExitCode.Usage, code: "invalid_base_url" });
  }
  const local = url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname);
  if (url.protocol !== "https:" && !local) {
    throw new CliError(`The API base URL must use https: ${raw}`, {
      exitCode: ExitCode.Usage,
      code: "invalid_base_url",
      hint: "Plain http is accepted only for localhost.",
    });
  }
  const path = url.pathname.replace(/\/+$/u, "").replace(/\/v1$/u, "");
  return `${url.origin}${path}`;
}

/**
 * A key goes into an HTTP header, so anything but printable ASCII (a line
 * break from a sloppy paste, a space) is refused here, by name of the
 * problem only. Left to `fetch`, the header error would quote the key.
 */
function checkKey(raw: string | undefined): string | undefined {
  const key = raw?.trim();
  if (!key) return undefined;
  if (!/^[\x21-\x7e]+$/u.test(key)) {
    throw new CliError("The API key contains spaces, line breaks or other characters a key never has.", {
      exitCode: ExitCode.Auth,
      code: "invalid_api_key",
      hint: "Copy the key again from https://www.sume.com/dashboard/api-keys.",
    });
  }
  return key;
}

function withTimeout(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

function parseJson(text: string): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const STATUS_TEXT: Record<number, string> = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  408: "Request Timeout",
  413: "Payload Too Large",
  429: "Too Many Requests",
  500: "Internal Server Error",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
};

function toErrorBody(json: unknown, status: number, text: string, host: string): ApiErrorBody {
  const error = (json as { error?: unknown } | undefined)?.error;
  if (error && typeof error === "object" && typeof (error as ApiErrorBody).code === "string") {
    return { ...(error as ApiErrorBody) };
  }
  // Not the API's own envelope: a proxy or load balancer answered. Its HTML
  // page says nothing useful, so name the status; short plain text is kept.
  const name = `${status}${STATUS_TEXT[status] ? ` ${STATUS_TEXT[status]}` : ""}`;
  const snippet = text.trim().replace(/\s+/gu, " ").slice(0, 200);
  const readable = snippet && !snippet.startsWith("<") ? `: ${snippet}` : "";
  return {
    code: `http_${status}`,
    message: `${host} answered ${name}${readable}.`,
    ...(status >= 500 ? { retryable: true } : {}),
  };
}

function retryAfterMs(headers: Headers, body: ApiErrorBody): number | undefined {
  const header = Number(headers.get("retry-after"));
  const seconds = Number.isFinite(header) && header > 0 ? header : (body.retry_after_seconds ?? undefined);
  if (seconds === undefined || !(seconds > 0)) return undefined;
  return Math.min(seconds * 1000, MAX_RETRY_DELAY_MS);
}

/** 0.5 s, 1 s, 2 s, … with ±25% jitter, capped at 8 s. */
export function backoffMs(attempt: number): number {
  const base = Math.min(500 * 2 ** (attempt - 1), 8000);
  return Math.round(base * (0.75 + Math.random() * 0.5));
}

function networkError(url: string, error: unknown, attempts = 1): CliError {
  const host = new URL(url).host;
  const tries = attempts > 1 ? `, tried ${attempts} times` : "";
  return new CliError(`Could not reach ${host} (${networkReason(error)}${tries}).`, {
    code: "network_error",
    hint: "Check your connection, or the base URL with `sume auth status`.",
    cause: error,
  });
}

/** `timed out`, `ECONNREFUSED`, `ENOTFOUND`…: the short reason a request never got an answer. */
export function networkReason(error: unknown): string {
  if (!(error instanceof Error)) return redact(String(error));
  if (error.name === "TimeoutError") return "timed out";
  // Node wraps the reason in `cause` (an AggregateError when it tried several
  // addresses); Bun puts a code on the error itself.
  const cause = error.cause as { code?: string; message?: string; errors?: { code?: string }[] } | undefined;
  const code = cause?.code ?? cause?.errors?.find((e) => e.code)?.code ?? (error as { code?: string }).code;
  if (code) return code;
  return redact(cause?.message || error.message);
}

/** Errors from the HTTP stack can quote header values; never let a key through. */
export function redact(text: string): string {
  return text.replace(/Bearer\s+\S+/giu, "Bearer [redacted]").replace(/sume_[A-Za-z0-9_-]{8,}/gu, "[redacted key]");
}
