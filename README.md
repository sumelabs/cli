<h1 align="center">sume</h1>

<p align="center">
  Images, video, audio and 3D from your terminal, on the <a href="https://www.sume.com">Sume API</a>.
</p>

<p align="center">
  <a href="https://github.com/sumelabs/cli/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/sumelabs/cli/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/sumelabs/cli/releases"><img alt="Release" src="https://img.shields.io/github/v/release/sumelabs/cli?sort=semver"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue"></a>
  <img alt="Node.js 22+" src="https://img.shields.io/badge/node-%E2%89%A522-339933">
</p>

<p align="center">
  <img src="docs/demo.gif" alt="sume listing OpenAI models, generating a cup image with gpt-image-2, then turning it into a video with grok-imagine-video-1.5" width="820">
  <br><sub>A real session against the API, played at 1.5×.</sub>
</p>

`sume` runs any model on the [Sume API](https://www.sume.com) from one command. It covers image, video, audio (TTS & music), 3D, lip-sync and captions. It shows the price in dollars before you spend, submits the job, waits for it, and saves the file next to you. The same command works for a person at a terminal and for a script or an AI agent: add `--json` and every command prints one JSON document.

- **Prompt to file in one command.** `sume run <model> "<prompt>"` (or `sume generate` / `sume gen`) submits, polls and downloads.
- **Every Sume API model behind one key.** Images, video, TTS, music, 3D, lip-sync and captions, with prices from `sume models` and voices from `sume voices`.
- **Know the price first.** `sume estimate` is free and needs no key. `--max-usd` refuses anything over budget.
- **Local files just work.** Pass `--image ./photo.png`; it is uploaded for you.
- **Safe to retry.** Submits carry an idempotency key, the CLI's own retries reuse it, and an error after a submit names the key or the job, so a retry never pays twice.
- **Made for scripts and agents.** `sume agent` prints the whole setup on one page for an agent to follow. `--json` everywhere, documented exit codes, a machine-readable command list, and an [agent skill](skills/sume/SKILL.md).
- **Every field is a flag.** Anything a model's endpoint takes can be passed by name: `--rendering_speed fast`, `--captions.style glass`.
- **One self-contained binary.** No runtime to install, no dependencies, no telemetry, no background update checks.

> [!NOTE]
> The CLI calls sume.com's production API, `https://api.sume.com`, with keys from [sume.com → Settings → API keys](https://www.sume.com/dashboard/api-keys). `https://api.open.sume.com` is Sume Open's API, not sume.com's; see [API hosts](#api-hosts). The [API docs](https://docs.sume.com/public-api) are on docs.sume.com.

## Contents

- [Install](#install)
- [Quick start](#quick-start)
- [Commands](#commands)
- [Prices and spending](#prices-and-spending)
- [Scripts and agents](#scripts-and-agents)
- [Configuration](#configuration)
- [How it works](#how-it-works)
- [Troubleshooting](#troubleshooting)
- [Uninstall](#uninstall)
- [Contributing](#contributing)

## Install

**macOS and Linux**

```sh
curl -fsSL https://raw.githubusercontent.com/sumelabs/cli/main/install.sh | sh
```

**Windows (PowerShell)**

```powershell
irm https://raw.githubusercontent.com/sumelabs/cli/main/install.ps1 | iex
```

Both scripts download the binary for your platform from the [latest release](https://github.com/sumelabs/cli/releases/latest), check it against the release's SHA-256 checksums, and put it on your `PATH` (`~/.sume/bin`, or `%LOCALAPPDATA%\sume\bin` on Windows). Builds exist for macOS (Apple silicon and Intel), Linux (x64 and arm64, glibc and musl) and Windows x64. On Alpine, install the C++ runtime first: `apk add libstdc++ libgcc`. Set `SUME_CLI_VERSION=0.1.0` to pin a version, `SUME_CLI_INSTALL_DIR` to choose the folder, or `SUME_CLI_NO_MODIFY_PATH=1` to leave your `PATH` alone.

**With Node.js 22 or newer**

```sh
npm install -g https://github.com/sumelabs/cli/releases/latest/download/sume.tgz
```

**From source**

```sh
git clone https://github.com/sumelabs/cli.git && cd sume-cli
npm ci && npm run build && npm link
```

Check it with `sume --version`.

## Quick start

**For a coding agent** the whole path is three commands, with no setup step in between:

```sh
curl -fsSL https://raw.githubusercontent.com/sumelabs/cli/main/install.sh | sh  # on PATH in this same shell
sume init                                                       # AGENTS.md + Claude skill (+ Cursor rule)
sume run gpt-image-2 "a red kite over a beach" -q low -o out/   # prints the saved file's path
```

The key comes from `SUME_API_KEY` or `./.env`; a person makes it at sume.com → Settings → API keys. The host needs nothing. `sume agent` prints the page `init` writes, followed by every model with its price per image or second.

**1. Sign in.** Use the same Sume sign-in as the hosted MCP:

```sh
sume login             # a browser opens; choose Allow. Over SSH or with no browser: sume login --device
```

Or use an API key: make one at [sume.com → Settings → API keys](https://www.sume.com/dashboard/api-keys), then `sume auth login` (paste it; it is checked, then stored for your user only), or `export SUME_API_KEY="sume_live_..."` for the current shell.

**2. Make an image.** This one costs under a cent:

```console
$ sume run gpt-image-2 "a ceramic cup on a wooden table, morning light" -q low -o cup.png
Job job_7558248a-3a25-4b2a-9f6a-832bdc23b846
✓ gpt-image-2 completed in 15s · $0.0060
  cup.png  934 KB · image/png
```

**3. Turn it into a video.** The local file is uploaded first. This one costs $0.05:

```console
$ sume run grok-imagine-video-1.5 "slow push in, steam rising" --image cup.png -d 4 -r 480p
↑ cup.png 934 KB uploaded
Job job_90f64f18-cd22-4ab3-8fc3-2a241a8678a5
✓ grok-imagine-video-1.5 completed in 26s · $0.0500
  grok-imagine-video-1.5-90f64f18.mp4  957 KB · video/mp4
```

<table>
  <tr>
    <td align="center"><img src="docs/cup.jpg" width="256" alt="A ceramic cup on a wooden table in morning light"><br><sub><code>cup.png</code> · gpt-image-2</sub></td>
    <td align="center"><img src="docs/cup-video.gif" width="256" alt="The same cup with steam rising, camera pushing in"><br><sub><code>grok-imagine-video-1.5-90f64f18.mp4</code></sub></td>
  </tr>
</table>

**4. Explore.** `sume models` lists every model with its starting price, and `sume models <id>` shows what a model takes:

```console
$ sume models seedance-2-mini
seedance-2-mini — Seedance 2.0 Mini (ByteDance)
Generates video from text, an image, references · 480p to 720p · 4–15 s · native audio

Kind           video
Modes          text-to-video, image-to-video, reference-to-video
Price          from $0.0879/s
               480p  $0.0879/s
               720p  $0.1890/s
Takes          text to video, image to video, end frame, reference images, reference videos,
               reference audio, audio
Resolutions    480p, 720p
Duration       4–15 s
Aspect ratios  auto, adaptive, 21:9, 16:9, 4:3, 1:1, 3:4, 9:16

Try it
  $ sume run seedance-2-mini "a paper boat drifting down a rain gutter" -d 4 -r 480p
```

## Commands

| Command | What it does |
|---|---|
| [`run`](#run) | Generate an image, video, audio or 3D asset and save it (`generate`, `gen`) |
| [`estimate`](#estimate) | Price a request in dollars, free |
| [`upload`](#upload) | Upload local files, or copy URLs, to Sume storage |
| [`models`](#models) | List models and prices (`--image`, `--video`, `--audio`, `--tts`, `--music`, `--3d`), or show one |
| [`voices`](#models) | List voices for text-to-speech models (`--family`, `--model`, `--language`) |
| [`schema`](#schema) | Every input a model takes: type, limits, choices, flag |
| [`jobs`](#jobs) | List, wait for, inspect, follow and cancel jobs |
| [`balance`](#account) | What the workspace can spend, in dollars and credits |
| [`usage`](#account) | What recent jobs cost (`usage`, `usage list`, `usage get`) |
| [`account`](#account) | The workspace and key in use (`account`, `account status`, `me`, `whoami`) |
| [`workspaces`](#login) | List your workspaces, and switch the one a sign-in works in |
| [`login`](#login) | Sign in with Sume (browser or `--device` code), or save an API key |
| [`logout`](#login) | Revoke the sign-in and forget the saved key |
| [`agent`](#agent) | One page for an agent: setup, how to run, every model and its price |
| [`init`](#agent) | Write that page into the project: AGENTS.md, a Claude skill, a Cursor rule |
| [`auth`](#auth) | Save, check or forget your key |
| [`doctor`](#doctor) | Check the install, the key and the connection |
| `completion` | Shell completion for bash, zsh and fish |
| `update` | Update a standalone install to the latest release |
| `version` | Print the version |

Older names keep working: `sume catalog list` runs `sume models`, `sume models list` lists them all, and `sume jobs result <job>` is `sume jobs get`. Every command has `--help`, and `--version` works at any depth. Global flags work anywhere: `--json`, `--quiet`, `--verbose` (each API call with its request id), `--no-color`, `--api-key` and `--base-url`.

### run

```sh
sume run <model> [prompt] [flags]
```

`run` picks the right endpoint for the model, uploads any local files, submits with an idempotency key, waits, and saves the result. Without `-o`, files land in the current directory as `<model>-<job>.<ext>` and never overwrite anything.

```sh
# Edit an image with a reference
sume run gpt-image-2 "the same cup, at night by candlelight" --image cup.png -q medium

# Video from text, with a budget
sume run seedance-2-mini "a paper boat drifting down a rain gutter" -d 4 -r 480p --max-usd 0.50

# Lip-sync a clip to speech
sume run veed-lipsync --video talk.mp4 --audio line.wav -d 6

# Text-to-speech (find voices with `sume voices`)
sume run sonic-3 "Hello from Sume." --voice <voice-id> -o hello.mp3

# Music generation
sume run lyria-3.5 "warm lo-fi Rhodes beat" -d 30 --instrumental -o beat.mp3

# 3D mesh generation & tools
sume run tripo-3d-3.1 "a low-poly ceramic teapot" -o teapot.glb
sume run tripo-3d-animate --file ./teapot.glb -o animated.glb

# Video Remix (maps -i to image_urls and targets /v1/sume/remix/*/v1.0)
sume run sume-remix-object-swap "swap the mug for a brass lantern" --video clip.mp4 -i lantern.png

# Burn captions into a clip (every field is a flag; dots reach nested ones)
sume run veed-subtitles --video clip.mp4 -d 12 --captions.style glass

# Submit now, collect later (a job id's first 8 characters are enough)
sume run kling-3 "a red kite over a beach" -d 5 --no-wait
sume jobs wait 7513b52d

# Watch the job's events as they happen, and name the files yourself
sume run seedance-2-mini "a paper boat" -d 4 --logs -o "out/{model}-{job}.{ext}"
```

| Flags | |
|---|---|
| **Inputs** | `-p, --prompt` · `--transcript` · `-i, --image` (repeatable) · `--end-image` · `--video` · `--audio` · `--file` (`.glb`) · `--voice` · `--language` · `--lyrics` · `--instrumental` · `--ref-image`, `--ref-video`, `--ref-audio` (repeatable) · `--mask`. Media flags take a public https URL or a local file. |
| **Settings** | `-a, --aspect-ratio` · `-r, --resolution` · `-d, --duration` · `-q, --quality` · `-n, --num-images` · `--format` · `--size` · `--background` · `--[no-]generate-audio` · `--<field> <value>` for any other field in `sume schema <model>` (`--rendering_speed fast`, `--captions.style glass`, `--no-<field>` for false) · `--set key=value` does the same (JSON values, `a.b` nesting, `key[]=` to append) · `--input body.json` (or `-` for stdin) |
| **Output** | `-o, --output <file, dir/ or template>` · `--logs` (stream the job's events) · `--no-download` (print URLs) · `--all-files` (also save intermediate files, like a video's poster frame) · `--timeout 20m` · `--open` |
| **Submit** | `--max-usd <dollars>` · `--dry-run` (print the request and price) · `--no-wait` · `--webhook <url>` · `--idempotency-key <key>` |

A flag that a model's endpoint does not take is refused before anything is sent: `--duration` on an image model, for example. A `--<field>` flag the endpoint does not have is refused with the closest name (`--renderng_speed` → `--rendering_speed`); a `--set` field gets a warning with a suggestion (`qualty` → `quality`). Values follow the field's type, so `--prompt 1984` stays text and `--num_images 2` is a number. Ctrl-C stops waiting, not the job: the CLI prints the job id, and `sume jobs wait <id>` picks it up later.

`-o` takes a file name, a directory (ending in `/`), or a template with `{model}`, `{job}` (8 characters), `{job_id}`, `{index}`, `{ext}` and `{type}`. Named files and templates overwrite; the default names never do.

### estimate

```console
$ sume estimate seedance-2-mini "a paper boat" -d 4 -r 480p
$0.3516  seedance-2-mini · 4s · 480p · 40.176 × 1000 video tokens
```

`estimate` takes the same input flags as `run` and submits nothing. Local files are not uploaded to price a request. Some models are priced by the length of a file (lip-sync by the speech, some video models by a reference clip), and Sume reads that length from the file itself: `estimate` then says which file, and the command that uploads it so its URL can be priced. `sume run` uploads such a file before it prices the run, so `--max-usd` is checked against the real file and nothing is submitted over it. If the API prices something other than what you asked for, `estimate` says so. A 99-second request on a 15-second model, for example, is priced as 15 seconds.

### upload

```sh
sume upload photo.png clip.mp4                 # prints one media URL per file
sume upload https://example.com/shared/a.mp4   # copies a remote file in, for links that expire
```

### models

```sh
sume models                         # every model, with its starting price
sume models --video                 # shorthand: --image, --video, --audio, --tts, --music, --3d
sume models --kind video            # or --kind image|video|lipsync|captions|3d|audio|tts|music
sume models --company google
sume models seedance                # filter by any word
sume models veed-subtitles          # one model: inputs, limits, prices, notes
sume models --brief                 # one line each: price per unit, inputs, limits; cheapest first
sume voices --family sonic          # list voices for TTS models (--model <id>, --language ko)
```

`--brief --json` is the short list for an agent choosing a model: about 12 KB for the whole catalog instead of 85 KB.

### schema

```console
$ sume schema veed-subtitles
veed-subtitles — inputs for POST /v1/video-router/generate

FIELD                       TYPE                           FLAG
video_url                   url                            --video
    Source clip for video-to-video models.
captions                    object                         --set
    Caption models only (veed-subtitles): burns styled lines into video_url.
  captions.style *          string                         --set
      The caption style (see the model's catalog constraints).
duration                    integer 2–600                  -d, --duration
…
```

`schema` lists every field of the model's endpoint with its type, limits, choices and the flag that sets it; `--full` prints whole descriptions and `--json` the schema itself. `sume run <model> --help` ends with the same table. The schema ships inside the CLI (taken from the API's OpenAPI document at release), so it works offline.

### jobs

```sh
sume jobs list [--status processing] [--limit 50]
sume jobs get <id>              # input, timing, error, files
sume jobs status <id>           # one status read
sume jobs wait <id> [-o dir/]   # wait for it, then save its files
sume jobs events <id> [--follow]   # the job's timeline; --follow tails it until it ends
sume jobs cancel <id>           # only before generation starts; refunded
```

`<id>` is a full job id or a unique start of one, such as the 8 characters in a file name (`gpt-image-2-0ae33f04.png` → `0ae33f04`).

### agent

```sh
sume init                       # write the page into AGENTS.md and .claude/skills/sume/SKILL.md (+ .cursor/rules if .cursor/ exists)
sume agent                      # print the page, what this machine uses, and every model with its price
sume agent --json               # the same as fields: install, default_base_url, key.set, models[], …
sume agent --write CLAUDE.md    # the page as a marked block in any one file
```

The page is what an agent needs and nothing else: the install line, where the key comes from (`SUME_API_KEY` or `./.env`), the host (`https://api.sume.com`, nothing to set) and the one to avoid (`https://api.open.sume.com`), three commands that make a file, the spend cap, and what each exit code means. `init` and `--write` keep it between markers, so running them again refreshes the page and leaves the rest of the file alone; `init` makes no network calls. `agent` adds the live model list from the public catalog (no key).

### account

```sh
sume balance                    # $36.71 (2,294 credits)  Personal (personal)
sume usage list --limit 5       # what the newest jobs cost: job, operation, status, credits, dollars
sume account get                # the workspace the key bills, and the key's name, prefix and scopes
sume balance --json | jq -r .balance.available_usd
```

A key belongs to one workspace, so these show where runs are billed and what is left before you spend. `auth status` and `doctor` show the same workspace and balance. When the key comes from `./.env`, `run` and `upload` say so, and name the workspace it bills.

### login

```sh
sume login                                  # browser sign-in, the same one the hosted MCP uses
sume login --device                         # a code to approve on any device: SSH, CI, an agent's machine
printenv SUME_API_KEY | sume login --with-key   # save an API key instead (sume login --api-key <KEY> works too)
sume workspaces list                        # your personal workspace and teams; * marks the one in use
sume workspaces select "Acme Team"          # runs bill that workspace from now on (by id or exact name)
sume auth token                             # a current access token, for a script that calls the API itself
sume logout                                 # revoke the sign-in, and forget it and any saved key
```

A sign-in keeps a one-hour access token and a refresh token in the config file (mode `0600`), and refreshes on its own. Parallel commands share one refresh. The token is asked for `https://api.sume.com` only (or the host you sign in for, with `--base-url`), so it is never sent to another host. With no terminal (CI, an agent), `sume login` prints a code to approve instead of opening a browser. A sign-in can switch workspaces; an API key always works in the workspace it was made in. `SUME_API_KEY`, `--api-key` and `./.env` still win over a sign-in.

### auth

```sh
sume auth login                                  # prompts, hidden
printenv SUME_API_KEY | sume auth login --with-key   # from stdin
sume auth status                                 # which key and host, and whether the key works
sume auth logout                                 # forget the saved key
```

### doctor

```console
$ sume doctor
✓ CLI     sume 0.5.0 (bun 1.4.2, darwin arm64, standalone)
✓ Update  latest release
✓ Config  ~/.config/sume/config.json (mode 600)
✓ API     https://api.sume.com · ok · build 8c2739aeb (v1.0.13) · 197ms
✓ Models  52 models in the catalog · 117ms
✓ Key     sume_live_Xy12_ab3…9QzK (SUME_API_KEY) · accepted · 120ms · Personal (personal)
✓ Balance $36.71 (2,294 credits)
✓ Media   media.sume.com reachable · 97ms
```

`doctor` exits non-zero when a check fails (3 for the key), and `--json` returns every check. It spends nothing.

## Prices and spending

Sume API keys pay in US dollars from your sume.com workspace balance; top up under **Settings → Billing**.

- **Before you submit:** `sume estimate` and `sume run --dry-run` show the price for free. The estimate is what a completed job is charged.
- **When you submit:** the price is reserved. With `--max-usd` (or `SUME_CLI_MAX_USD` in the environment, for every run), the CLI checks the estimate first and submits nothing if the price is higher (exit code 7).
- **When the job ends:** a completed job is charged; a failed or canceled job is refunded.
- **Retries never double-charge:** every submit carries an `Idempotency-Key`, and a retried submit returns the original job. If the CLI gives up on a submit, the error prints the key (`idempotency_key` in `--json`); rerun with `--idempotency-key <key>` to adopt the job rather than create another.

## Scripts and agents

**`--json`** prints exactly one JSON document on stdout for every command, errors included, and nothing on stderr. Abridged:

```console
$ sume run gpt-image-2 "a red kite over a beach, flat illustration" -q low -o kite.png --max-usd 0.02 --json
{
  "job": { "id": "job_d45000cc-9bc7-4631-8feb-18e596a6da3d", "model": "gpt-image-2", "status": "completed" },
  "usd": "0.0060",
  "elapsed_ms": 15093,
  "artifacts": [
    {
      "id": "artf_oaWANFBUVhkFz_urjAHjBw21wn_qb_Ya",
      "type": "image",
      "url": "https://media.sume.com/artifacts/artf_oaWANFBUVhkFz_urjAHjBw21wn_qb_Ya/images.png",
      "content_type": "image/png",
      "path": "/home/you/kite.png",
      "bytes": 618337
    }
  ],
  "idempotency_key": "05614b0e-04ac-4c56-84d6-6d303e8744d4"
}
```

Without `--json`, results go to stdout and everything else (progress, notes, errors) to stderr, so `sume run … | xargs open` gets just the file paths.

**`SUME_CLI_OUTPUT=json`** makes every command print JSON as if it had `--json`, for an agent harness that cannot add a flag. `SUME_CLI_OUTPUT=auto` does so only when stdout is not a terminal. Completion scripts stay shell code either way.

**Exit codes** are stable:

| Code | Meaning |
|---|---|
| `0` | Success |
| `1` | Unexpected error, network failure, server error |
| `2` | Bad command line: unknown flag, missing argument |
| `3` | No key, wrong or revoked key, or a route the key may not call |
| `4` | The API refused the request: invalid input, unknown model or job |
| `5` | The job failed or was canceled (`sume jobs get <id>` says why; it is refunded) |
| `6` | `--timeout` passed while the job was still running |
| `7` | Balance too low, or the price is over `--max-usd` |
| `8` | Rate limit or concurrency cap; retry later |
| `130` | Stopped by Ctrl-C, SIGTERM or SIGHUP (the job keeps running; the error names it) |

**The whole command tree as JSON:** `sume --help --json`. It is generated from the same definitions as `--help`, so it never drifts. `sume schema <model> --json` gives a model's inputs the same way.

**Events:** `run --logs --json` adds the job's events to the document; `sume jobs events <id> --follow --json` prints one JSON event per line until the job ends.

**Agent skill.** [`skills/sume/SKILL.md`](skills/sume/SKILL.md) teaches coding agents (Claude Code and others that read skills) to pick a model, check the price, cap the spend and handle long jobs. Copy it into your agent's skills folder:

```sh
mkdir -p ~/.claude/skills/sume
curl -fsSL https://raw.githubusercontent.com/sumelabs/cli/main/skills/sume/SKILL.md -o ~/.claude/skills/sume/SKILL.md
```

## Configuration

| Setting | Flag | Environment | Saved in config |
|---|---|---|---|
| API key | `--api-key` | `SUME_API_KEY`, or that line in `./.env` | `sume auth login`, `sume login --with-key` |
| Sume sign-in | | | `sume login` (browser or `--device`) |
| API host | `--base-url` | `SUME_API_BASE_URL` | `sume auth login --base-url …`, `sume login --base-url …` |
| Output | `--json` | `SUME_CLI_OUTPUT=json` (or `auto`) | |
| Spend cap per run | `--max-usd` | `SUME_CLI_MAX_USD` | |

A flag beats the environment, which beats `./.env`, which beats the config file, where a Sume sign-in is used before a saved key. From `./.env` the CLI reads `SUME_API_KEY` and nothing else: the API host never comes from a project file, so a cloned repo cannot send your saved key elsewhere. The config file is `~/.config/sume/config.json` (`$XDG_CONFIG_HOME` is honored, `%APPDATA%\sume` on Windows, or `$SUME_CLI_CONFIG_DIR`). It is created readable by your user only. The key in it is not encrypted, so treat it like an SSH key, or use `SUME_API_KEY` instead.

Color follows the terminal; `NO_COLOR=1` or `--no-color` turns it off and `FORCE_COLOR=1` turns it on. Completion caches model ids for a day under `~/.cache/sume`.

### API hosts

| Host | What it is | Keys |
|---|---|---|
| `https://api.sume.com` (default) | sume.com's production API, released as `v*` tags | [sume.com → Settings → API keys](https://www.sume.com/dashboard/api-keys) |
| `https://api.dev.sume.com` | sume.com's development API: every new commit, same models | www.dev.sume.com (Sume staff) |
| `https://api.open.sume.com` | **Not sume.com.** Sume Open's API, for [opensume](https://github.com/sumelabs/opensume-cli) | sume.com keys do not work there |

A key works only on the host it was made for. On another host it is refused like a wrong key, and the error names the other host to try. `sume doctor` shows which host and release you are on, and fails on `api.open.sume.com`.

**Shell completion** (commands, flags and model ids):

```sh
eval "$(sume completion bash)"     # in ~/.bashrc
eval "$(sume completion zsh)"      # in ~/.zshrc
sume completion fish > ~/.config/fish/completions/sume.fish
```

## How it works

```text
sume run  ──▶  POST /v1/{image,video}-router/generate   202 + job id, with an Idempotency-Key
              ──▶  GET  /v1/jobs/{id}/status                until terminal
              ──▶  GET  /v1/jobs/{id}/result                artifacts on media.sume.com
              ──▶  download each file                        through a .part file, then renamed
```

- **Picking the endpoint.** The model's `kind` in the catalog decides it. Image models go to the image router; video, lip-sync and captions go to the video router.
- **Polling.** The CLI follows the API's `next_poll_after_seconds`, capped at 5 s for the first minute of waiting, 10 s up to ten minutes, and 15 s after that, so a job that finishes early is noticed early. Transient errors (network, 429, 5xx) are retried and do not end the wait. If several reads in a row fail, the CLI says it lost contact, keeps trying, and says when it is back.
- **Retries.** Reads, submits that carry an idempotency key, upload targets and the upload itself are retried with backoff, honoring `retry-after`. A connection that drops halfway through an answer counts as a network error. When retries run out, the error says how many tries there were. A proxy's HTML error page is reported by its status, like `502 Bad Gateway`, with a pointer to https://status.sume.com.
- **Files.** By default the CLI saves a job's final outputs. Intermediate files, like a video's poster frame, are listed in `--json` and saved only with `--all-files`.
- **Saving safely.** Each file is written to a `.part` file and gets its name only when it is complete. Before that, the CLI checks the size against `Content-Length` and against the job's declared size and checksum when it has them. An empty body or a web page in place of an image is refused and retried. A full or read-only disk is reported at once rather than retried.
- **Partial saves.** One file that cannot be saved does not stop the others. The command exits 1, names the missing files and prints the command that gets them. A file already saved under the job's default name is complete, so `sume jobs wait <id>` skips it and fetches only what is missing.
- **Checked before paying.** `run` checks everything it can on this machine before it submits: that `-o` can be written (or that the current folder can, without `-o`), that every local file exists and has a media type, the key, the webhook URL, the idempotency key, and number ranges. An empty value, such as `--image "$UNSET"`, is refused rather than dropped.
- **Signals.** Ctrl-C, SIGTERM and SIGHUP stop the wait, not the job. The CLI exits 130 with an error that names the job (`job_id` in `--json`), so a harness that kills a slow run can still collect it with `sume jobs wait`.

## Troubleshooting

| You see | What to do |
|---|---|
| `No API key or Sume sign-in` (exit 3) | `sume login`, or export `SUME_API_KEY`. |
| `login_required` (exit 3) | The sign-in expired or was revoked. `sume login` again. |
| `This Sume sign-in can only read` (exit 3) | The sign-in was allowed without **Create and spend credits**. Run `sume login` again and keep it on. |
| `workspace_fixed` (exit 4) | An API key works in its own workspace only. `sume login` signs in with Sume, which can switch. |
| `Missing or invalid API key` (exit 3) | The key is wrong, revoked, or made for the other [API host](#api-hosts). The error names the host to try; otherwise create a new key at sume.com → Settings → API keys. |
| `The API key contains spaces, line breaks…` (exit 3) | The key was pasted with extra characters. Copy it again. |
| `open_key_route_not_allowed` (exit 3) | Sume API keys call images, video, jobs and prices only. |
| `Balance too low` (exit 7) | Top up at sume.com → Settings → Billing. The error shows the price and your balance; `sume balance` shows it any time. |
| `concurrency_limit_reached` (exit 8) | Your workspace has as many jobs in flight as it may. Wait for one to finish. |
| `Stopped waiting after …` (exit 6) | The job is still running. `sume jobs wait <id>` collects it later; do not resubmit. |
| `Saved 1 of 2 files. Could not download …` (exit 1) | The job finished and was paid for; one file did not arrive. Run the command the error prints (`sume jobs wait <id>`); it fetches only the missing files. |
| `Cannot save files to …` (exit 2) | `-o` (or the current folder) cannot be written. Nothing was submitted. Pick another folder, or pass `--no-download` to print URLs. |
| `--image is empty` (exit 2) | A flag got an empty value, usually from a shell variable that is not set. |
| `Lost contact with the API` | Status reads are failing. The CLI keeps trying until `--timeout`; the job keeps running. See https://status.sume.com. |
| Anything else | Run `sume doctor`, then re-run with `--verbose` and quote the request id (`req_…`) when you ask for help. |

## Uninstall

```sh
rm -rf ~/.sume ~/.config/sume ~/.cache/sume   # binary, saved key, completion cache
```

Then remove the two lines the installer added to your shell profile (`# sume` and the `export PATH=…` under it), or `~/.config/fish/conf.d/sume.fish` for fish. On Windows, delete `%LOCALAPPDATA%\sume` and `%APPDATA%\sume`, and remove the folder from your user `PATH`. If you installed with npm: `npm uninstall -g sume`.

## Contributing

Bug reports, ideas and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers setup, tests and releases. Security problems go through [SECURITY.md](SECURITY.md), not public issues. Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE) © 2026 Sume Labs
