import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ROUTER_SCHEMAS } from "../src/generated/router-schemas.ts";
import { MockApi, TEST_KEY } from "./helpers/mock-api.ts";
import { runCli, tempDir } from "./helpers/run-cli.ts";

let api: MockApi;
const cli = (args: string[], options: Parameters<typeof runCli>[1] = {}) =>
  runCli(args, { baseUrl: api.url, key: TEST_KEY, ...options });

beforeAll(async () => {
  api = await new MockApi().start();
  api.extendedCatalog = true;
});
afterAll(async () => {
  await api.stop();
});
beforeEach(() => {
  api.requests.length = 0;
  api.balanceUsd = 10;
});

describe("v0.6.0 full modality & Higgsfield BP parity", () => {
  it("contains zero Fastlane references in vendored router schemas", () => {
    expect(JSON.stringify(ROUTER_SCHEMAS).toLowerCase()).not.toContain("fastlane");
  });

  it("supports shorthand kind flags (--image, --video, --audio, --tts, --music, --3d) on models", async () => {
    const audio = await cli(["models", "--audio", "--json"]);
    expect(audio.code).toBe(0);
    expect(audio.json<{ id: string }[]>().map((m) => m.id)).toEqual(
      expect.arrayContaining(["sonic-3", "qwen3-tts-voice-clone", "seed-audio-1.5", "lyria-3.5"]),
    );

    const tts = await cli(["models", "--tts", "--json"]);
    expect(tts.code).toBe(0);
    expect(tts.json<{ kind: string }[]>().every((m) => m.kind === "tts")).toBe(true);

    const music = await cli(["models", "--music", "--json"]);
    expect(music.code).toBe(0);
    expect(music.json<{ id: string }[]>().map((m) => m.id)).toEqual(["lyria-3.5"]);

    const threeD = await cli(["models", "--3d", "--json"]);
    expect(threeD.code).toBe(0);
    expect(threeD.json<{ id: string }[]>().map((m) => m.id)).toEqual(["tripo-3d-3.1", "tripo-3d-animate"]);

    // Unauthenticated --audio falls back cleanly to vendored TTS + Music model list
    const offlineAudio = await cli(["models", "--audio", "--json"], { key: null });
    expect(offlineAudio.code).toBe(0);
    const offlineIds = offlineAudio.json<{ id: string }[]>().map((m) => m.id);
    expect(offlineIds).toContain("sonic-3");
    expect(offlineIds).toContain("lyria-3.5");
  });

  it("lists and filters TTS voices via `sume voices` (--family, --model, --language)", async () => {
    const all = await cli(["voices", "--json"]);
    expect(all.code).toBe(0);
    expect(all.json<{ family: string; voices: { id: string }[] }>()).toMatchObject({
      family: "sonic",
      voices: expect.arrayContaining([expect.objectContaining({ id: "voice_sonic_warm" })]),
    });

    const ko = await cli(["voices", "--model", "sonic-3", "--language", "ko", "--json"]);
    expect(ko.code).toBe(0);
    expect(ko.json<{ voices: { id: string }[] }>().voices.map((v) => v.id)).toEqual(["voice_sonic_ko"]);
  });

  it("estimates and runs TTS, voice-clone TTS, scene-audio TTS, and Music models", async () => {
    const ttsEst = await cli(["estimate", "sonic-3", "Hello world", "--voice", "voice_sonic_warm", "--json"]);
    expect(ttsEst.code).toBe(0);
    expect(ttsEst.json()).toMatchObject({ model: "sonic-3", usd: "0.0160" });

    const ttsRun = await cli([
      "run",
      "sonic-3",
      "Hello world",
      "--voice",
      "voice_sonic_warm",
      "--language",
      "en",
      "--no-wait",
      "--json",
    ]);
    expect(ttsRun.code).toBe(0);
    const ttsCall = api.calls("POST", "/v1/tts-router/generate").at(-1);
    expect(ttsCall?.body).toMatchObject({
      model: "sonic-3",
      transcript: "Hello world",
      voice: { mode: "id", id: "voice_sonic_warm" },
      language: "en",
    });

    const cloneDry = await cli([
      "run",
      "qwen3-tts-voice-clone",
      "Clone line",
      "--audio",
      "https://example.com/ref.wav",
      "--dry-run",
      "--json",
    ]);
    expect(cloneDry.code).toBe(0);
    expect(cloneDry.json()).toMatchObject({
      endpoint: "POST /v1/tts-router/generate",
      body: {
        transcript: "Clone line",
        voice: { mode: "clone", reference_audio_url: "https://example.com/ref.wav" },
      },
    });

    const sceneDry = await cli(["run", "seed-audio-1.5", "rain on a tin roof", "-d", "8", "--dry-run", "--json"]);
    expect(sceneDry.code).toBe(0);
    expect(sceneDry.json()).toMatchObject({
      body: { prompt: "rain on a tin roof", duration_seconds: 8 },
    });

    const musicRun = await cli([
      "run",
      "lyria-3.5",
      "warm lo-fi beat",
      "--instrumental",
      "-d",
      "30",
      "--format",
      "mp3",
      "--no-wait",
      "--json",
    ]);
    expect(musicRun.code).toBe(0);
    const musicCall = api.calls("POST", "/v1/music-router/generate").at(-1);
    expect(musicCall?.body).toMatchObject({
      model: "lyria-3.5",
      prompt: "warm lo-fi beat",
      instrumental: true,
      duration_seconds: 30,
      output_format: "mp3",
    });
  });

  it("runs 3D generation and 3D mesh tools (uploading local .glb via --file)", async () => {
    const dir = tempDir();
    const glb = join(dir, "hero.glb");
    writeFileSync(glb, Buffer.from("glTF-fake-mesh"));

    const gen = await cli(["run", "tripo-3d-3.1", "ceramic teapot", "--no-wait", "--json"]);
    expect(gen.code).toBe(0);
    const genCall = api.calls("POST", "/v1/3d").at(-1);
    expect(genCall?.body).toMatchObject({ model: "tripo-3d-3.1", prompt: "ceramic teapot" });

    const tool = await cli(["run", "tripo-3d-animate", "--file", glb, "--no-wait", "--json"], { cwd: dir });
    expect(tool.code).toBe(0);
    const toolCall = api.calls("POST", "/v1/3d").at(-1);
    expect(toolCall?.body).toMatchObject({
      model: "tripo-3d-animate",
      file_url: expect.stringContaining("/media/asset_"),
    });

    const sch = await cli(["schema", "tripo-3d-3.1", "--json"]);
    expect(sch.code).toBe(0);
    expect(sch.json<{ endpoint: string; fields: Record<string, unknown> }>()).toMatchObject({
      endpoint: "POST /v1/3d",
      fields: expect.objectContaining({ texture_quality: expect.objectContaining({ enum: ["standard", "detailed"] }) }),
    });
  });

  it("routes Remix models to /v1/sume/remix/.../v1.0 with image_urls and without model in body", async () => {
    const swap = await cli([
      "run",
      "sume-remix-object-swap",
      "replace mug with brass lantern",
      "--video",
      "https://example.com/clip.mp4",
      "-i",
      "https://example.com/a.png",
      "-i",
      "https://example.com/b.png",
      "-d",
      "6",
      "--no-wait",
      "--json",
    ]);
    expect(swap.code).toBe(0);
    const swapCall = api.calls("POST", "/v1/sume/remix/object-swap/v1.0").at(-1);
    expect(swapCall?.body).toEqual({
      prompt: "replace mug with brass lantern",
      video_url: "https://example.com/clip.mp4",
      image_urls: ["https://example.com/a.png", "https://example.com/b.png"],
      duration: 6,
    });
    expect(swapCall?.body).not.toHaveProperty("model");

    const restyle = await cli([
      "run",
      "sume-remix-restyle",
      "--video",
      "https://example.com/clip.mp4",
      "--preset-id",
      "anime-v1",
      "--dry-run",
      "--json",
    ]);
    expect(restyle.code).toBe(0);
    expect(restyle.json()).toMatchObject({
      router: "remix-restyle",
      endpoint: "POST /v1/sume/remix/restyle/v1.0",
      body: { video_url: "https://example.com/clip.mp4", preset_id: "anime-v1" },
    });
  });

  it("routes Director Studio to /v1/sume/director-studio/1.0 with image_urls and without model in body", async () => {
    const dirRun = await cli([
      "run",
      "sume-director-studio-1",
      "slow dolly through neon alley",
      "-i",
      "https://example.com/char.png",
      "--video",
      "https://example.com/ref.mp4",
      "-d",
      "6",
      "--genre",
      "noir",
      "--no-wait",
      "--json",
    ]);
    expect(dirRun.code).toBe(0);
    const call = api.calls("POST", "/v1/sume/director-studio/1.0").at(-1);
    expect(call?.body).toMatchObject({
      prompt: "slow dolly through neon alley",
      image_urls: ["https://example.com/char.png"],
      video_urls: ["https://example.com/ref.mp4"],
      duration: 6,
      genre: "noir",
    });
    expect(call?.body).not.toHaveProperty("model");
  });

  it("supports ergonomic Higgsfield-style aliases (generate/gen, account/whoami, usage)", async () => {
    const gen = await cli(["generate", "gpt-image-2", "a cup", "--dry-run", "--json"]);
    expect(gen.code).toBe(0);
    expect(gen.json()).toMatchObject({ model: "gpt-image-2", endpoint: "POST /v1/image-router/generate" });

    const shortGen = await cli(["gen", "gpt-image-2", "a cup", "--dry-run", "--json"]);
    expect(shortGen.code).toBe(0);

    const acc = await cli(["account", "--json"]);
    expect(acc.code).toBe(0);
    expect(acc.json()).toMatchObject({ account: { workspace_id: "user_test" } });

    const status = await cli(["account", "status", "--json"]);
    expect(status.code).toBe(0);
    expect(status.json()).toEqual(acc.json());

    const whoami = await cli(["whoami", "--json"]);
    expect(whoami.code).toBe(0);
    expect(whoami.json()).toEqual(acc.json());

    const usageRes = await cli(["usage", "--json"]);
    expect(usageRes.code).toBe(0);
    expect(usageRes.json()).toHaveProperty("usage");
  });
});
