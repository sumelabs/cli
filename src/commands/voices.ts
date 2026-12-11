import type { Voice } from "../api/types.ts";
import type { Context } from "../context.ts";
import type { CommandSpec, Parsed } from "../lib/args.ts";
import { ExitCode, UsageError } from "../lib/errors.ts";
import { resolveModel } from "./shared.ts";

export const VOICE_FAMILIES = [
  "sonic",
  "eleven",
  "eleven_turbo",
  "seed_audio",
  "qwen",
  "minimax",
  "seed_speech",
  "inworld",
  "gemini",
] as const;

const VOICE_FLAGS = [
  {
    name: "family",
    short: "f",
    type: "string",
    choices: VOICE_FAMILIES,
    description: "Voice family (default: sonic)",
  },
  {
    name: "model",
    short: "m",
    type: "string",
    placeholder: "<id>",
    description: "Pick the voice family for this TTS model, like gemini-3.8-flash-tts",
  },
  {
    name: "language",
    short: "l",
    type: "string",
    placeholder: "<code>",
    description: "Filter by language code, like en, ko or ja",
  },
  {
    name: "gender",
    type: "string",
    placeholder: "<gender>",
    description: "Filter by gender, like female or male",
  },
] as const satisfies CommandSpec["flags"];

async function voicesCommand(parsed: Parsed, ctx: Context): Promise<number> {
  const { ui } = ctx;
  ctx.client().requireKey();
  const modelFlag = parsed.flags.model as string | undefined;
  let family = parsed.flags.family as string | undefined;
  if (modelFlag && family) {
    throw new UsageError("Pass either --family or --model, not both.");
  }
  if (modelFlag) {
    ui.spin(`Looking up ${modelFlag}`);
    const model = await resolveModel(ctx, modelFlag);
    const modelFamily =
      typeof model.capabilities?.voice_family === "string" ? model.capabilities.voice_family : undefined;
    if (!modelFamily) {
      ui.stopSpinner();
      throw new UsageError(
        `${model.id} does not use a preset voice family.`,
        "Pass --family explicitly, or check `sume models --tts` for speech models.",
      );
    }
    family = modelFamily;
  }
  const resolvedFamily = family ?? "sonic";
  ui.spin(`Loading ${resolvedFamily} voices`);
  const res = await ctx.client().listVoices(resolvedFamily, ctx.signal);
  ui.stopSpinner();

  const asked = parsed.args[0]?.trim();
  const query = asked === "list" ? undefined : asked?.toLowerCase();
  const language = (parsed.flags.language as string | undefined)?.toLowerCase();
  const gender = (parsed.flags.gender as string | undefined)?.toLowerCase();

  const list = res.voices.filter(
    (v: Voice) =>
      (!language || (v.language ?? "").toLowerCase().includes(language)) &&
      (!gender || (v.gender ?? "").toLowerCase() === gender) &&
      (!query ||
        [v.id, v.name, v.description ?? "", v.language ?? "", v.accent ?? "", ...(v.tags ?? [])].some((field) =>
          field.toLowerCase().includes(query),
        )),
  );

  if (ctx.json) {
    ui.json({ family: res.family, source: res.source, voices: list });
    return ExitCode.Ok;
  }
  if (list.length === 0) {
    ui.info(`No ${res.family} voices match${query ? ` "${asked}"` : ""}.`);
    return ExitCode.Ok;
  }
  const { c } = ui;
  ui.table(
    ["ID", "NAME", "LANGUAGE", "GENDER", "TAGS"],
    list.map((v) => [
      c.bold(v.id),
      v.name,
      v.language ?? "—",
      v.gender ?? "—",
      (v.tags ?? []).slice(0, 3).join(", ") || (v.accent ?? "—"),
    ]),
  );
  ui.info(
    c.dim(
      `\n${list.length} ${res.family} voice${list.length === 1 ? "" : "s"} (${res.source}). Use with: sume run <tts-model> "text" --voice <id>`,
    ),
  );
  if (!family && !modelFlag) {
    ui.info(c.dim(`Other families: --family ${VOICE_FAMILIES.filter((f) => f !== "sonic").join(" | ")}`));
  }
  return ExitCode.Ok;
}

const voicesList: CommandSpec = {
  name: "list",
  aliases: ["ls"],
  summary: "List voices for a TTS family or model",
  args: [{ name: "query", description: "Optional text to filter by name, tag or id" }],
  flags: VOICE_FLAGS,
  run: voicesCommand,
};

export const voices: CommandSpec = {
  name: "voices",
  aliases: ["voice"],
  group: "Models and jobs",
  summary: "List voices for text-to-speech models",
  description:
    "Reads GET /v1/tts-router/voices for a voice family (default: sonic) or for a specific TTS model (--model). " +
    'Pass a voice id to `sume run <tts-model> "hello" --voice <id>`.',
  args: [{ name: "query", description: "Optional text to filter by name, tag or id" }],
  flags: VOICE_FLAGS,
  examples: [
    "sume voices",
    "sume voices --family eleven --language en",
    "sume voices --model gemini-3.8-flash-tts",
    "sume voices warm --family sonic --json",
  ],
  commands: [voicesList],
  run: voicesCommand,
};
