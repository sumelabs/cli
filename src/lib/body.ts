import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { ROUTER_ENDPOINTS, type Router } from "../api/client.ts";
import type { CatalogModel } from "../api/types.ts";
import { CliError, ExitCode, UsageError } from "./errors.ts";
import { isHttpUrl } from "./media.ts";
import { fieldAt, typedValue } from "./schema.ts";

/** What `run` and `estimate` read from the command line. */
export interface InputFlags {
  prompt?: string | undefined;
  transcript?: string | undefined;
  image?: string[] | undefined;
  "end-image"?: string | undefined;
  video?: string | undefined;
  audio?: string | undefined;
  file?: string | undefined;
  voice?: string | undefined;
  language?: string | undefined;
  lyrics?: string | undefined;
  instrumental?: boolean | undefined;
  "ref-image"?: string[] | undefined;
  "ref-video"?: string[] | undefined;
  "ref-audio"?: string[] | undefined;
  mask?: string | undefined;
  "aspect-ratio"?: string | undefined;
  resolution?: string | undefined;
  duration?: number | undefined;
  quality?: string | undefined;
  "num-images"?: number | undefined;
  format?: string | undefined;
  size?: string | undefined;
  "generate-audio"?: boolean | undefined;
  background?: string | undefined;
  webhook?: string | undefined;
  set?: string[] | undefined;
  input?: string | undefined;
}

/** Request fields that carry media by URL. Local paths in them get uploaded. */
export const MEDIA_FIELDS = [
  "image_urls",
  "input_urls",
  "image_url",
  "first_frame_url",
  "end_image_url",
  "last_frame_url",
  "video_url",
  "video_urls",
  "audio_url",
  "audio_urls",
  "file_url",
  "character_image_url",
  "reference_image_urls",
  "reference_video_urls",
  "reference_audio_urls",
  "reference_audio_url",
  "mask_url",
  "mask_image_url",
] as const;

export const CUSTOM_MODEL_ENDPOINTS: Readonly<Record<string, { path: string; router: Router; sendModel: boolean }>> = {
  "sume-remix-motion-transfer": {
    path: "/v1/sume/remix/motion-transfer/v1.0",
    router: "remix",
    sendModel: false,
  },
  "sume-remix-object-swap": {
    path: "/v1/sume/remix/object-swap/v1.0",
    router: "remix",
    sendModel: false,
  },
  "sume-remix-restyle": {
    path: "/v1/sume/remix/restyle/v1.0",
    router: "remix-restyle",
    sendModel: false,
  },
  "sume-remix-lite-motion-transfer": {
    path: "/v1/sume/remix-lite/motion-transfer/v1.0",
    router: "remix",
    sendModel: false,
  },
  "sume-remix-lite-object-swap": {
    path: "/v1/sume/remix-lite/object-swap/v1.0",
    router: "remix",
    sendModel: false,
  },
  "sume-director-studio-1": {
    path: "/v1/sume/director-studio/1.0",
    router: "director",
    sendModel: false,
  },
  "sume-director-cast-1": {
    path: "/v1/sume/director-cast/1.0",
    router: "image",
    sendModel: false,
  },
  "sume-director-locations-1": {
    path: "/v1/sume/director-locations/1.0",
    router: "image",
    sendModel: false,
  },
  "sume-director-cinema-1": {
    path: "/v1/sume/director-cinema/1.0",
    router: "image",
    sendModel: false,
  },
};

export function routerFor(model: Pick<CatalogModel, "kind"> & { id?: string }): Router {
  if (model.id) {
    const custom = CUSTOM_MODEL_ENDPOINTS[model.id];
    if (custom) return custom.router;
  }
  switch (model.kind) {
    case "image":
      return "image";
    case "3d":
      return "3d";
    case "tts":
      return "tts";
    case "music":
      return "music";
    default:
      return "video";
  }
}

export function endpointFor(model: Pick<CatalogModel, "kind" | "capabilities"> & { id?: string }): string {
  const routes = model.capabilities?.routes;
  if (Array.isArray(routes)) {
    const post = routes.find((r): r is string => typeof r === "string" && r.startsWith("POST /v1/"));
    if (post) return post.slice(5).trim();
  }
  if (model.id) {
    const custom = CUSTOM_MODEL_ENDPOINTS[model.id];
    if (custom) return custom.path;
  }
  return ROUTER_ENDPOINTS[routerFor(model)];
}

export function sendsModelInBody(model: Pick<CatalogModel, "kind" | "capabilities"> & { id?: string }): boolean {
  if (model.id && model.id in CUSTOM_MODEL_ENDPOINTS) {
    return CUSTOM_MODEL_ENDPOINTS[model.id]?.sendModel ?? true;
  }
  const path = endpointFor(model);
  return !path.startsWith("/v1/sume/remix") && !path.startsWith("/v1/sume/director");
}

const only = (wanted: string, flag: string, model: CatalogModel) =>
  new UsageError(
    `--${flag} applies to ${wanted} models; ${model.id} is ${article(model.kind)} ${model.kind} model.`,
    `See what ${model.id} takes with \`sume models ${model.id}\`.`,
  );

const article = (word: string) => (/^[aeiou]/iu.test(word) ? "an" : "a");

const isSceneAudioTts = (model: CatalogModel) =>
  model.id === "seed-audio-1.5" || model.capabilities?.scene_audio === true;

const isVoiceCloneTts = (model: CatalogModel) =>
  model.id === "qwen3-tts-voice-clone" || model.capabilities?.voice_clone === true;

/**
 * Build the router request body. Precedence, lowest first: `--input` JSON,
 * the typed flags, then `--set key=value`. `model` is always the catalog id.
 */
export async function buildBody(
  model: CatalogModel,
  flags: InputFlags,
  stdin: () => Promise<string> = readStdin,
  cwd = process.cwd(),
): Promise<Record<string, unknown>> {
  const router = routerFor(model);
  const input = flags.input && flags.input !== "-" ? resolve(cwd, flags.input) : flags.input;
  const body: Record<string, unknown> = input ? await readInputJson(input, stdin, flags.input as string) : {};
  delete body.model;

  const set = (key: string, value: unknown) => {
    if (value !== undefined) body[key] = value;
  };
  const allow = (routers: readonly Router[], label: string, flag: keyof InputFlags, key: string, value: unknown) => {
    if (value === undefined) return;
    if (!routers.includes(router)) throw only(label, flag, model);
    body[key] = value;
  };

  if (flags.duration !== undefined && !Number.isInteger(flags.duration)) {
    throw new UsageError(`--duration takes whole seconds (got ${flags.duration}).`);
  }

  const images = flags.image ?? [];
  const isRemix = router === "remix" || router === "remix-restyle";

  if (router === "tts") {
    const sceneAudio = isSceneAudioTts(model);
    if (sceneAudio) {
      if (flags.transcript !== undefined) throw only("speech TTS", "transcript", model);
      set("prompt", flags.prompt);
      set("duration_seconds", flags.duration);
      if (images.length > 1) throw new UsageError(`${model.id} takes at most one --image.`);
      if (images.length === 1) body.image_url = images[0];
    } else {
      if (flags.prompt !== undefined && flags.transcript !== undefined) {
        throw new UsageError("Give the text once: as the second argument/--prompt or with --transcript, not both.");
      }
      set("transcript", flags.transcript ?? flags.prompt);
      if (flags.duration !== undefined) throw only("video or scene-audio", "duration", model);
      if (images.length > 0) throw only("image, video or 3D", "image", model);
    }
    if (flags.voice !== undefined) {
      body.voice = { mode: "id", id: flags.voice };
    }
    if (flags.audio !== undefined) {
      if (!isVoiceCloneTts(model)) throw only("lip-sync, music or voice-clone", "audio", model);
      body.voice = { mode: "clone", reference_audio_url: flags.audio };
    }
    set("language", flags.language);
    set("webhook_url", flags.webhook);
    for (const [flag, val, label] of [
      ["end-image", flags["end-image"], "video"],
      ["video", flags.video, "video"],
      ["file", flags.file, "3D"],
      ["lyrics", flags.lyrics, "music"],
      ["instrumental", flags.instrumental, "music"],
      ["ref-image", nonEmpty(flags["ref-image"]), "video"],
      ["ref-video", nonEmpty(flags["ref-video"]), "video"],
      ["ref-audio", nonEmpty(flags["ref-audio"]), "video"],
      ["mask", flags.mask, "image"],
      ["aspect-ratio", flags["aspect-ratio"], "image or video"],
      ["resolution", flags.resolution, "image or video"],
      ["quality", flags.quality, "image"],
      ["num-images", flags["num-images"], "image"],
      ["format", flags.format, "image or music"],
      ["size", flags.size, "image"],
      ["background", flags.background, "image"],
      ["generate-audio", flags["generate-audio"], "video"],
    ] as const) {
      if (val !== undefined) throw only(label, flag, model);
    }
  } else if (router === "music") {
    set("prompt", flags.prompt);
    set("lyrics", flags.lyrics);
    set("instrumental", flags.instrumental);
    set("duration_seconds", flags.duration);
    set("language", flags.language);
    set("reference_audio_url", flags.audio);
    set("output_format", flags.format);
    set("webhook_url", flags.webhook);
    if (images.length > 1) throw new UsageError("Music models take at most one --image.");
    if (images.length === 1) body.image_url = images[0];
    for (const [flag, val, label] of [
      ["transcript", flags.transcript, "TTS"],
      ["voice", flags.voice, "TTS"],
      ["end-image", flags["end-image"], "video"],
      ["video", flags.video, "video"],
      ["file", flags.file, "3D"],
      ["ref-image", nonEmpty(flags["ref-image"]), "video"],
      ["ref-video", nonEmpty(flags["ref-video"]), "video"],
      ["ref-audio", nonEmpty(flags["ref-audio"]), "video"],
      ["mask", flags.mask, "image"],
      ["aspect-ratio", flags["aspect-ratio"], "image or video"],
      ["resolution", flags.resolution, "image or video"],
      ["quality", flags.quality, "image"],
      ["num-images", flags["num-images"], "image"],
      ["size", flags.size, "image"],
      ["background", flags.background, "image"],
      ["generate-audio", flags["generate-audio"], "video"],
    ] as const) {
      if (val !== undefined) throw only(label, flag, model);
    }
  } else if (router === "3d") {
    set("prompt", flags.prompt);
    if (images.length > 1) {
      throw new UsageError(
        "3D models take one --image for single-view generation.",
        'For multi-view, pass --set \'views=[{"view":"front","url":"..."},{"view":"back","url":"..."}]\'.',
      );
    }
    if (images.length === 1) body.image_url = images[0];
    set("file_url", flags.file);
    set("webhook_url", flags.webhook);
    for (const [flag, val, label] of [
      ["transcript", flags.transcript, "TTS"],
      ["voice", flags.voice, "TTS"],
      ["language", flags.language, "TTS or music"],
      ["lyrics", flags.lyrics, "music"],
      ["instrumental", flags.instrumental, "music"],
      ["end-image", flags["end-image"], "video"],
      ["video", flags.video, "video"],
      ["audio", flags.audio, "video or audio"],
      ["ref-image", nonEmpty(flags["ref-image"]), "video"],
      ["ref-video", nonEmpty(flags["ref-video"]), "video"],
      ["ref-audio", nonEmpty(flags["ref-audio"]), "video"],
      ["mask", flags.mask, "image"],
      ["aspect-ratio", flags["aspect-ratio"], "image or video"],
      ["resolution", flags.resolution, "image or video"],
      ["duration", flags.duration, "video"],
      ["quality", flags.quality, "image"],
      ["num-images", flags["num-images"], "image"],
      ["format", flags.format, "image"],
      ["size", flags.size, "image"],
      ["background", flags.background, "image"],
      ["generate-audio", flags["generate-audio"], "video"],
    ] as const) {
      if (val !== undefined) throw only(label, flag, model);
    }
  } else {
    set("prompt", flags.prompt);

    if (images.length > 0) {
      if (router === "image" || isRemix || router === "director") {
        body.image_urls = images;
      } else if (images.length > 1) {
        throw new UsageError(
          "Video models take one --image (the first frame).",
          "Use --end-image for the last frame, or --ref-image for reference images.",
        );
      } else {
        body.image_url = images[0];
      }
    }
    allow(["video"], "video", "end-image", "end_image_url", flags["end-image"]);
    if (flags.video !== undefined) {
      if (router === "director") body.video_urls = [flags.video];
      else allow(["video", "remix", "remix-restyle"], "video", "video", "video_url", flags.video);
    }
    if (flags.audio !== undefined) {
      if (router === "director") body.audio_urls = [flags.audio];
      else allow(["video"], "video", "audio", "audio_url", flags.audio);
    }
    const refImages = nonEmpty(flags["ref-image"]);
    if (refImages !== undefined) {
      if (router === "director") {
        body.image_urls = [...(Array.isArray(body.image_urls) ? (body.image_urls as string[]) : []), ...refImages];
      } else {
        allow(["video", "remix", "remix-restyle"], "video", "ref-image", "reference_image_urls", refImages);
      }
    }
    const refVideos = nonEmpty(flags["ref-video"]);
    if (refVideos !== undefined) {
      if (router === "director") {
        body.video_urls = [...(Array.isArray(body.video_urls) ? (body.video_urls as string[]) : []), ...refVideos];
      } else {
        allow(["video"], "video", "ref-video", "reference_video_urls", refVideos);
      }
    }
    const refAudios = nonEmpty(flags["ref-audio"]);
    if (refAudios !== undefined) {
      if (router === "director") {
        body.audio_urls = [...(Array.isArray(body.audio_urls) ? (body.audio_urls as string[]) : []), ...refAudios];
      } else {
        allow(["video"], "video", "ref-audio", "reference_audio_urls", refAudios);
      }
    }
    allow(["image"], "image", "mask", "mask_url", flags.mask);
    allow(["3d"], "3D", "file", "file_url", flags.file);
    allow(["tts"], "TTS", "transcript", "transcript", flags.transcript);
    allow(["tts"], "TTS", "voice", "voice", flags.voice);
    allow(["tts", "music"], "TTS or music", "language", "language", flags.language);
    allow(["music"], "music", "lyrics", "lyrics", flags.lyrics);
    allow(["music"], "music", "instrumental", "instrumental", flags.instrumental);

    if (flags["aspect-ratio"] !== undefined) {
      allow(["image", "video", "director"], "image or video", "aspect-ratio", "aspect_ratio", flags["aspect-ratio"]);
    }
    set("resolution", flags.resolution);
    allow(["video", "remix", "remix-restyle", "director"], "video", "duration", "duration", flags.duration);
    allow(["image"], "image", "quality", "quality", flags.quality);
    allow(["image"], "image", "num-images", "num_images", flags["num-images"]);
    allow(["image"], "image", "format", "output_format", flags.format);
    allow(["image"], "image", "size", "image_size", flags.size);
    allow(["image"], "image", "background", "background", flags.background);
    allow(["video", "director"], "video", "generate-audio", "generate_audio", flags["generate-audio"]);
    if (flags.webhook !== undefined) {
      allow(["image", "video"], "image or video", "webhook", "webhook_url", flags.webhook);
    }
  }

  for (const entry of flags.set ?? []) applySet(body, entry, router);
  delete body.model;
  // Lip-sync and captions are billed by the clip's length, which the API
  // requires up front; without it the price is refused with no hint why.
  if (
    (model.kind === "lipsync" || model.kind === "captions") &&
    body.duration === undefined &&
    body.duration_seconds === undefined
  ) {
    throw new UsageError(
      `${model.id} needs --duration: the clip's length in whole seconds${model.kind === "lipsync" ? " (the audio's, for a photo)" : ""}.`,
    );
  }
  return body;
}

const nonEmpty = (list: string[] | undefined) => (list && list.length > 0 ? list : undefined);

/**
 * `key=value`, where the value is JSON when it parses as JSON (numbers,
 * booleans, arrays, objects) and a string otherwise. `a.b=1` sets a nested
 * field; `key[]=value` appends to a list.
 */
export function applySet(body: Record<string, unknown>, entry: string, router?: Router): void {
  const eq = entry.indexOf("=");
  if (eq <= 0) throw new UsageError(`--set takes key=value (got "${entry}").`);
  let key = entry.slice(0, eq).trim();
  const raw = entry.slice(eq + 1);
  const append = key.endsWith("[]");
  if (append) key = key.slice(0, -2);
  const path = key.split(".");
  if (path.some((part) => !/^[A-Za-z0-9_-]+$/u.test(part))) {
    throw new UsageError(`--set key "${key}" may use letters, digits, "_" and "-", with "." between levels.`);
  }
  if (path.includes("__proto__") || path.includes("constructor") || path.includes("prototype")) {
    throw new UsageError(`--set key "${key}" is not allowed.`);
  }
  if (path.length === 1 && path[0] === "model") {
    throw new UsageError("--set cannot change the model; it is the first argument of the command.");
  }
  // With the router known, the field's own type decides: `prompt=1984` stays text.
  const value = router ? typedValue(fieldAt(router, path), key, raw, parseValue) : parseValue(raw);
  let target = body;
  for (const part of path.slice(0, -1)) {
    const next = target[part];
    if (next === undefined) target[part] = {};
    else if (!next || typeof next !== "object" || Array.isArray(next)) {
      throw new UsageError(`--set ${key}: "${part}" is already set to a non-object value.`);
    }
    target = target[part] as Record<string, unknown>;
  }
  const leaf = path[path.length - 1] as string;
  if (append) {
    const current = target[leaf];
    target[leaf] = Array.isArray(current) ? [...current, value] : current === undefined ? [value] : [current, value];
  } else {
    target[leaf] = value;
  }
}

export function parseValue(raw: string): unknown {
  const trimmed = raw.trim();
  if (trimmed === "") return "";
  if (/^-?\d+$/u.test(trimmed) && !Number.isSafeInteger(Number(trimmed))) return trimmed;
  if (/^(-?\d+(\.\d+)?([eE][+-]?\d+)?|true|false|null)$/u.test(trimmed) || /^[[{"]/u.test(trimmed)) {
    try {
      return JSON.parse(trimmed);
    } catch {
      // Not JSON after all: keep the text.
    }
  }
  return raw;
}

async function readInputJson(
  path: string,
  stdin: () => Promise<string>,
  source = path,
): Promise<Record<string, unknown>> {
  let text: string;
  try {
    text = path === "-" ? await stdin() : await readFile(path, "utf8");
  } catch (cause) {
    if (cause instanceof CliError) throw cause;
    const code = (cause as NodeJS.ErrnoException).code;
    const why =
      code === "ENOENT"
        ? "no such file"
        : code === "EISDIR"
          ? "it is a folder"
          : code === "EACCES"
            ? "permission denied"
            : (code ?? "error");
    throw new CliError(`Cannot read --input ${source}: ${why}.`, {
      exitCode: ExitCode.Usage,
      code: "input_unreadable",
      cause,
    });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (cause) {
    throw new CliError(`--input ${source} is not valid JSON: ${(cause as Error).message}.`, {
      exitCode: ExitCode.Usage,
      code: "input_invalid",
      cause,
    });
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new CliError(`--input ${source} must be a JSON object (the request body).`, {
      exitCode: ExitCode.Usage,
      code: "input_invalid",
    });
  }
  return parsed as Record<string, unknown>;
}

export async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) throw new UsageError("--input - reads JSON from stdin, but stdin is a terminal.");
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

/** Every string in the body's media fields: URLs and local paths alike. */
export function mediaValues(body: Record<string, unknown>): string[] {
  const values: string[] = [];
  for (const field of MEDIA_FIELDS) {
    const value = body[field];
    for (const item of Array.isArray(value) ? value : [value]) if (typeof item === "string" && item) values.push(item);
  }
  const voice = body.voice;
  if (voice && typeof voice === "object" && !Array.isArray(voice)) {
    const ref = (voice as Record<string, unknown>).reference_audio_url;
    if (typeof ref === "string" && ref) values.push(ref);
  }
  for (const listField of ["views", "medias"] as const) {
    const entries = body[listField];
    if (Array.isArray(entries)) {
      for (const entry of entries) {
        if (entry && typeof entry === "object" && typeof (entry as Record<string, unknown>).url === "string") {
          const url = (entry as Record<string, unknown>).url as string;
          if (url) values.push(url);
        }
      }
    }
  }
  return values;
}

/** Every local file path in the body's media fields, in order, deduplicated. */
export function localMediaPaths(body: Record<string, unknown>): string[] {
  return [...new Set(mediaValues(body).filter((item) => !isHttpUrl(item)))];
}

/** Swap local paths for the URLs they were uploaded to. */
export function replaceMedia(body: Record<string, unknown>, urls: ReadonlyMap<string, string>): void {
  for (const field of MEDIA_FIELDS) {
    const value = body[field];
    if (typeof value === "string") body[field] = urls.get(value) ?? value;
    else if (Array.isArray(value)) body[field] = value.map((v) => (typeof v === "string" ? (urls.get(v) ?? v) : v));
  }
  const voice = body.voice;
  if (voice && typeof voice === "object" && !Array.isArray(voice)) {
    const rec = voice as Record<string, unknown>;
    if (typeof rec.reference_audio_url === "string") {
      rec.reference_audio_url = urls.get(rec.reference_audio_url) ?? rec.reference_audio_url;
    }
  }
  for (const listField of ["views", "medias"] as const) {
    const entries = body[listField];
    if (Array.isArray(entries)) {
      for (const entry of entries) {
        if (entry && typeof entry === "object" && typeof (entry as Record<string, unknown>).url === "string") {
          const rec = entry as Record<string, unknown>;
          rec.url = urls.get(rec.url as string) ?? rec.url;
        }
      }
    }
  }
}
