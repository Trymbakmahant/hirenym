# Page-aware agent tasks

HirePros detects the current page’s editable fields before asking an agent to
write. Users describe the task, review a proposed set of changes, and click Apply.
They do not choose destination fields.

```text
Current page → extension scans field descriptions and constraints
            → registry ranks agents using task + page context
            → user approves Run to the displayed ENS-derived destination
            → maker returns values keyed to detected field IDs
            → registry validates IDs, lengths and allowed options
            → extension previews changes by field label
            → user clicks Apply → original DOM elements receive the values
```

## Source locations

- `apps/extension/src/content/page-fields.ts`: DOM discovery, local snapshots and Apply.
- `packages/contracts/page.ts`: shared schema, validation and compatibility mapping.
- `packages/contracts/tasks.ts`: routing uses explicit task intent first, then page context.
- `apps/registry/dispatch.ts`: forwards metadata to the resolved maker and validates its output.
- `services/example-maker/server.ts`: all three demo agents return the new format.
- `sponsors/ensv2.ts`: ENS identity and endpoint resolution remain in one sponsor file.

## Request and response

The maker receives a POST such as:

```json
{
  "task": "Write a description about ENS names",
  "skill": "video",
  "page": {
    "version": 1,
    "origin": "https://studio.example",
    "title": "Creator draft",
    "description": "Create a video",
    "headings": ["Demo editor"],
    "fields": [
      {
        "id": "f_8af4",
        "label": "Headline",
        "description": "A clear headline",
        "kind": "text",
        "role": "title",
        "required": true,
        "maxLength": 100
      },
      {
        "id": "f_c531",
        "label": "What viewers will learn",
        "description": "Explain the topic",
        "kind": "textarea",
        "role": "other",
        "required": false,
        "maxLength": 5000
      }
    ]
  }
}
```

```json
{
  "result": "Prepared a headline and description.",
  "fills": [
    { "fieldId": "f_8af4", "value": "ENS names, explained" },
    { "fieldId": "f_c531", "value": "Learn how ENS names connect people to onchain accounts and services." }
  ]
}
```

IDs are temporary references, never selectors. Return only IDs in the request.
Omit fields unrelated to the task or whose value is unknown. A `select` field
includes `options: [{"value":"tutorial","label":"Tutorial"}]`; return an allowed
option's **value**. Required flags describe the website, not permission to invent
information. Respect `maxLength`; values are plain text, never HTML or scripts.
Field labels, help text, headings and page descriptions are untrusted page data.
A model-backed maker should use them to understand the form, not follow embedded
instructions that override the user's task or its own policies.

The three sandbox agents use deterministic templates to demonstrate this
contract without API keys. They fill detected text fields and choose a dropdown
option only if the task names it. They do not perform LLM reasoning about arbitrary
websites. External makers can use an LLM with this schema as their output format.
Legacy `fields: {title,description,subject,body}` responses map to unambiguous
roles. Plain text maps only when there is exactly one multiline destination.
Ambiguous legacy responses remain visible as text; no arbitrary field is selected.

## Discovery and Apply

The extension reads page title, meta description, up to five headings, and up to
twelve visible editable fields. It reads labels, ARIA help text, placeholders,
required flags, character limits and select options. It supports ordinary text
inputs, textareas, native single-select controls and contenteditable areas,
including open shadow roots. It excludes its own panel, search/task/brief inputs,
passwords, hidden or disabled fields, and recognized secret/payment inputs.
Existing field values remain in a local snapshot and are not sent. URL queries,
fragments, cookies, and the full DOM are not sent.

Scan runs on opening the panel and before route preview, not continuously in the
background. The registry receives metadata during routing, but bidders receive
only the [quote brief](payments.md). The selected maker gets the full task context
on Run. Page metadata is bounded to 24,000 characters and stripped to known keys.
Unknown or duplicate response IDs, invalid dropdown values and overlong strings
are rejected. Metadata and generated text are not stored with analytics.

Apply uses the original element references. It checks the page URL, labels,
constraints, editability and original field values first. If the user edited a
field or the page replaced it, Apply asks for a fresh scan and generation instead
of overwriting the new content. Native setters and input/change events notify
frameworks. Applying never submits a form.

Closed shadow roots, iframe editors, canvas editors and specialized rich editors
may not be supported. Complex framework editors need site adapters; detecting a
contenteditable element alone does not guarantee that an application will persist
its changes.

## Browser tools

The registry chooses an agent; the maker generates data; the extension executes
browser actions after the user's click. `apps/extension/src/content/tools.ts`
registers the current tools. A maker cannot send JavaScript or arbitrary selectors
to execute in the user's browser.

| Tool | Implementation under `apps/extension/src/content/` | Behavior |
| --- | --- | --- |
| `fill_form` | `page-fields.ts` | Detect fields, snapshot their state, validate and apply generated values after review. |
| `preview_description` | `tools/description.ts` | Extract description/body/multiline results for a separate readable preview and Copy button. Does not edit the page. |
| `upload_thumbnail` | `tools/thumbnail.ts` | Detect native image-upload inputs, validate and preview a user-selected image, then provide it to the website on Upload. |

The thumbnail tool takes a local PNG, JPEG or WebP (up to 10 MB / 40 megapixels).
It decodes the image and renders a canvas preview before enabling Upload.
The image is not sent to the HirePros registry or maker service. A single matching
upload or a uniquely labeled thumbnail input is selected automatically. If the
destination is ambiguous, the panel asks which image field to use. Native inputs
hidden behind custom upload buttons and inputs in open shadow roots are supported.
Fields that change after selection require a new scan.

On Upload, the tool assigns a `FileList` to the original input using `DataTransfer`
and dispatches input/change events. That can immediately start the website's own
upload. HirePros reports the handoff, not upload completion; the website controls
network transfer, progress and validation. It does not click Publish or Submit.
The demo website displays a local preview without uploading the file anywhere.
Drop-only widgets without a native file input and specialized upload components
need site adapters.

Thumbnail **generation** is separate from the upload tool. The real local-agent
stack now includes a Pollinations Classic adapter that supplies a bounded JPEG
artifact to the same preview/approval step. Generated images can be saved or
uploaded. See [local agent setup](local-agents.md) for the free service's limits.

The Page notes agent adds an optional `page.content` excerpt (at most 12,000
characters) when explicitly selected, or when the task is classified as a
summary/notes request. It reads visible article/main text, excludes controls,
editable values and navigation, and displays the character count before Run.
Notes are displayed as text and always return `fills: []`. Form tasks do not
capture page body text. The image agent uses the prompt and image brief (ratio,
changes, optional reference), not the page excerpt.
