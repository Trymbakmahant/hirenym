# Three real agents for local testing

All agent code is TypeScript. The extension executes browser actions, the local
agent service handles model calls, and the registry routes requests and records
feedback. The three agents share one HTTP process on port 4175.

| Agent | Endpoint | Model / provider | Result |
| --- | --- | --- | --- |
| Form filling | `/agents/form` | Ollama, default `qwen2.5:1.5b` | Validated values for detected page field IDs |
| Page notes ×3 | `/agents/notes-alpha` `notes-beta` `notes-gamma` | Same local Ollama model | Short notes based on a captured page excerpt |
| Thumbnail generation | `/agents/thumbnail` | Pollinations Classic, anonymous free image API | JPEG preview, Save image, and optional Upload thumbnail |

The three notes agents share one model but differ in care — alpha reads the full
excerpt with strict grounding, beta uses a looser prompt, gamma is cheap and only
reads the first part of the page. They compete in one skill so you can watch
reputation emerge: every agent starts with a smoothed score of 0.5
(`(accepted + 1) / (accepted + rejected + 2)`), and each accept/reject verdict
moves it toward its true quality. Request quotes for a notes task, deliberately
pick different bidders, rate each result, and the ranking re-sorts within a few jobs.

## Start

Install [Ollama](https://ollama.com/download) and open its app, or run `ollama serve`
in a terminal. Then, from the HirePros repository:

```sh
ollama pull qwen2.5:1.5b
npm ci
npm run agents:up
npm run agents:status
```

The default text model is about 1 GB. The download happens once; the model runs
on your computer with no per-request API fee. A small model is suitable for
testing but can produce weaker copy or omit fields. Change `OLLAMA_MODEL` in
`.env` to a larger installed model if your hardware and disk space permit.
`OLLAMA_URL` defaults to `http://127.0.0.1:11434`.

`agents:up` builds the project and starts detached background services:

- Registry and dashboard: `http://127.0.0.1:4173/dashboard`
- Example website: `http://127.0.0.1:4174`
- Agent health: `http://127.0.0.1:4175/health`
- Local supervisor: port 4176
- Logs: `.data/local-agents.log`

If `npm run demo` or `npm run maker` is already using these ports, stop those
processes first. The startup command refuses to kill unrelated processes.
Ollama is managed separately; the stack does not stop your Ollama app.

```sh
npm run agents:down
```

To run just the agent HTTP process in a terminal: `npm run agents`.
You can call its endpoints directly using the same `{task,skill,page}` protocol
described in [page-agents.md](page-agents.md).

## Try each agent in the extension

Reload HirePros in `chrome://extensions`, refresh the website, then press
**⌘⇧Y** (Mac) or **Ctrl+Shift+Y**.

1. **Form filling:** open the example website. Choose Form filling and ask
   “Write a friendly title and description for a video explaining ENS names.”
   Optionally attach one UTF-8 `.md`/`.markdown` file or unlocked, text-based `.pdf`
   under **Source document**. Instructions are optional. Bids include the format
   and byte count, never a filename or document text. The local registry verifies
   the file against the quote and extracts text in memory on Run; the selected
   maker receives `sourceText`, not the original file. Use only a maker you trust.
   Limits: 2 MiB, 12,000 extracted characters and 40 PDF pages; no OCR.
   Request agent quotes → choose by rating and price → Run task → review → Apply to page.
2. **Page notes:** open an article or documentation page. Choose Page notes
   and ask “Summarize this page in five short notes.” The panel shows how much
   page text will be sent. Run and read/copy the result; no form values change.
3. **Thumbnail:** choose Generate thumbnail and describe an image, for example
   “A friendly green robot explaining blockchain names, bold shapes, dark
   background, wide composition, no lettering.” Review the generated image
   under Upload thumbnail. Save it, or click Upload thumbnail to hand it to the
   website’s detected image-upload input.

The local directory uses `form.local.demo`, `notes-alpha/beta/gamma.local.demo` and
`thumbnail.local.demo`. These are clearly marked local test identities, not ENS
registrations. The stack uses `.data/local-agents.sqlite`; the older template
sandbox remains available through `npm run demo` with its own database.

## What is free?

The text agents use the downloaded open model in Ollama. They do not need a key,
cloud account or paid plan. Form labels and the page-notes excerpt stay on the
local machine with the default configuration.

The image agent uses [Pollinations Classic](https://github.com/pollinations/pollinations/blob/master/APIDOCS.md).
Its current documented free limits are one image at a time, at least 45 seconds
apart per IP, with a maximum image area of 768×768. Choose wide (768×432),
square (768×768) or portrait (432×768). For a new image, the task and change
instructions go to Pollinations. With a reference, the built-in maker instead
uses local Ollama to interpret edit instructions and Sharp to crop, adjust color
or brightness, mirror, soften or sharpen the supplied pixels. This is not
generative object replacement. The panel downscales and re-encodes references
as JPEGs. Makers bidding on the task see whether a reference exists, not its pixels.
Free images may include a Pollinations logo. Availability and limits can change;
the service has no uptime guarantee. Prompts/results may be publicly cached, so
do not include confidential information. Only the explicit image prompt is sent;
page content and form metadata are not sent to Pollinations.

HTTP 402/429 means wait and try again. The code never follows a payment challenge,
adds a card, or silently switches to a paid model. No API key is needed for this
Classic endpoint. It is not an offline image model.

## Code and boundaries

- `services/local-agents/form.ts`: form-specific prompt and per-field JSON schema.
- `services/local-agents/notes.ts`: grounded summarization prompt; no DOM writes.
- `services/local-agents/thumbnail.ts`: free image-provider call, quotas and image validation.
- `services/local-agents/ollama.ts`: shared model client, readiness and timeouts.
- `services/local-agents/server.ts`: bounded per-agent HTTP endpoints and `/health`.
- `scripts/local-agents.ts`: background start/status/stop with owned child processes.

The form agent uses Ollama's [structured outputs](https://docs.ollama.com/capabilities/structured-outputs)
and validates the result again before it can reach a field. Its prompt instructs
the model to omit unknown personal details. Model output still needs review.
Notes summarize an excerpt, not necessarily the whole document; PDFs, cross-origin
frames and content hidden behind an application editor may not be readable.
Images are decoded and previewed before the user approves an upload.

For a production maker, deploy behind public HTTPS and publish the corresponding
ENS records. These local endpoints are bound to localhost and are intended for
testing, not public hosting.

## Verification

`npm test` builds everything and runs contract/provider tests without paid model
calls. With this stack and its Ollama model ready, run:

```sh
node scripts/check-extension.mjs --local-agents
```

This uses a temporary Chrome profile and performs real form, notes and image
requests. It confirms preview-before-apply, notes without field writes, and a
generated thumbnail handed to the demo upload input. Allow for the free image
quota; `--text-only` skips image generation and `--image-only` skips the text agents.
Set `CHROME_BINARY` if Chrome is not at the standard macOS location.
