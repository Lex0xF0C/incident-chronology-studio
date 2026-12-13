# AGENTS.md

Guidance for AI coding agents and human contributors working on **Incident Chronology Studio**.

The product is a single HTML file that runs entirely in the browser and handles sensitive incident data. Its value depends on a few promises that must never be broken. Read section 1 before changing anything.

## 1. Security invariants (non-negotiable)

If a change would violate any rule below, do not make it. Say so and propose an alternative instead, even if the user's request seems to ask for it.

### 1.1 No network communication
* Do not add `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `navigator.sendBeacon`, service workers, `importScripts`, or dynamically injected `<script>`, `<link>`, `<img>` or `<iframe>` pointing anywhere.
* Do not add external CDNs, web fonts, analytics, error reporters, LLM or API endpoints, or any third-party script.
* The `<meta http-equiv="Content-Security-Policy">` tag must stay at least as strict as:
  `default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'`
  Never loosen it. Tighten it if you can (for example by removing inline event handlers, which are already forbidden).
* Icons and images, if ever needed, must be `data:` URIs.

### 1.2 No persistent browser storage
* Do not use `localStorage`, `sessionStorage`, `IndexedDB`, WebSQL, the Cache API, cookies, or `window.name` tricks.
* All application state lives in in-memory JavaScript variables (the `state` object). Persistence happens only through explicit user actions: Save JSON, Copy Markdown, Download .md, Download .csv.
* Rationale: incident notes contain IPs, hostnames and IoCs. Closing the tab must leave nothing behind on the workstation.

### 1.3 XSS safety
* Escape every user-controlled or imported string with `esc()` before it goes into `innerHTML`, or use `textContent`. This includes IDs, phases, milestones, guide item and template IDs, category names and anything read from an imported file.
* Do not use inline event handlers (`onclick="…"`). Use `addEventListener` and event delegation with `data-*` attributes.
* Do not use `eval`, `new Function`, `setTimeout` with a string, or `document.write`.
* Never build HTML from imported JSON without going through the validation in 3.4.

### 1.4 Sample data must be fictional
* Use only reserved documentation values: IPs from RFC 5737 (`192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`), domains under `example.test`, `example.com` or `example.org`, and invented names.
* Never paste real incident data, real hostnames, real people or real indicators into samples, tests or docs.

## 2. Architecture rules

* **Single file.** Everything stays in `index.html` (HTML5, CSS3, vanilla ES6+). Do not add a build step, bundler, transpiler, framework or `package.json` dependency tree unless a maintainer explicitly asks.
* **Tests live outside the app.** The maintainer has approved a Playwright smoke test in `tests/smoke.mjs`. It is a development tool only: the page must never load anything from `tests/`, and Playwright is installed with `--no-save`, so there is still no `package.json`.
* **Compatibility.** Must work when opened directly from `file://` and on GitHub Pages, in current Chrome, Edge, Firefox and Safari, with no server.
* **Keep it small and readable.** Prefer plain functions and a single `state` object. Avoid cleverness; this file is reviewed by security-minded people.
* **No hidden behaviour.** Nothing may run on a timer to send, save or sync data.

## 3. Data model

### 3.1 Categories (five)
| Key | Purpose | Category fields |
|---|---|---|
| `OBSERVED_EVENT` | Confirmed technical facts, evidence, IoCs | `evidence` |
| `DECISION` | Choices, hypotheses adopted, rationale | `actor`, `rationale` |
| `ACTION` | Operations performed and outcomes | `assignee`, `artifact` |
| `COMMUNICATION` | Notifications and updates | `recipient`, `channel` |
| `CONTEXT_NOTE` | Unconfirmed information and possibilities | `basis`, `verify` |

Do not add, remove or rename categories without a maintainer's decision. If a category changes, update `CATS`, `FIELDS`, `IDF`, `SEC`, `CATKEY`, `CLS`, the form sections, the filter chips, the CSS, both i18n dictionaries, the Markdown report, the CSV export, the guide items, the samples, `README.md` and this file.

**Fact vs. possibility is a core idea.** `CONTEXT_NOTE` must always stay visually distinct and must appear in its own "Unconfirmed" section of the report, never mixed into confirmed facts. Promoting a note ("Confirm → Observed Event") opens the edit form in Observed Event mode with `basis` pre-filled as `evidence`; nothing changes until the user saves.

### 3.2 Time handling
* `time` is always required, in `YYYY-MM-DDTHH:mm` form, and is the sort key.
* `timeMode` is `exact`, `range` (uses `timeEnd`) or `text` (uses `timeText` as the displayed label). All three must keep working.
* A timezone label (`meta.tz`) is free text and is shown in the report. Do not silently convert times.
* Durations (see 3.5) are calculated from the times exactly as entered, on the assumption of one common timezone. Parse them with `Date.UTC` on the date-time parts, never with the local-time `Date` parser, so the result does not depend on the viewer's timezone or daylight saving time.

### 3.3 Phases
Phase IDs are `p0` to `p6` (Occurrence/Latency, Detection, Triage, Containment, Forensics, Eradication/Recovery, Communication). Store IDs, never display strings; labels come from the i18n dictionaries. Do not claim that the phase list formally implements NIST SP 800-61 Rev. 3, the ENISA guide or any other standard unless a real mapping has been added.

### 3.4 JSON schema and import validation
Export format: `{ app, schemaVersion: 5, meta: { title, commander, tz }, template: { id, na }, items: [...] }`. Do not export UI state (the hint toggle and the pending form link are UI state).

Import must remain defensive:
* Parse with `JSON.parse` only. Require `items` to be an array of at most 5000 entries.
* Allow-list `category`, `timeMode`, `phase`, `milestone`, `slot` (known guide item IDs only) and `template.id` (known template IDs only); validate `time` and `timeEnd` against the exact date-time pattern.
* Coerce every other value to a string and cap its length (summary 5000, category fields 1000, `timeText` 200, meta fields 200 or less).
* Keep only known guide item IDs as keys of `template.na`, and cap each reason at 300 characters. Coerce `slot` to a string before checking it, and look keys up with `hasOwnProperty`, never with `in` or a bare property read.
* Drop invalid entries and regenerate every `id`. Never trust imported IDs.
* Keep accepting legacy files: schema version 4 (no `reopened` milestone), schema version 3 (no `template` or `slot`), schema version 2 (also no `milestone`, which becomes empty) and schema version 1 (`eventTime`, English phase names).
* On any failure, show an error and leave the current state untouched. Ask for confirmation before replacing existing entries.

When the schema changes, raise `schemaVersion`, keep the older versions importable, and update this section and the README.

### 3.5 Milestones
A milestone is an optional tag (`milestone`) on any entry. It does not replace the category or the phase.

**Milestones record when something happened; they are not mandatory stages.** Incident response runs in parallel, loops back, is repeated and gets reopened (800-61r3 and the ENISA guide both describe this). Never block, reorder or warn about entries because of the order of their milestones, and do not present the milestone list as a required path.

* Keys, in a reference order (`MS`): `occurred`, `detected`, `declared`, `contained`, `eradicated`, `recovered`, `closed`, `reopened`. An empty string means no milestone. `reopened` means a closed incident was reopened, or a stage believed finished was not.
* Completion milestones (`DONE`): `contained`, `eradicated`, `recovered`, `closed`. For these, an entry in `range` mode counts at its `timeEnd`; every other milestone uses `time`.
* A milestone may have several entries. `msGot` returns, for each milestone, the first entry, the last entry and the count (by `mst`, which applies the range rule above). The report shows first, last and count.
* The report shows the milestones and the intervals listed in `PAIRS`, and only where both ends exist. Each interval runs from the first record of the starting milestone to the first record of the ending milestone, plus a second figure to the last record when the ending milestone has several entries. An interval that overlaps or is negative is shown as a number with a neutral note ("overlaps or runs in parallel"); never hide it, never call it an error. An interval that involves a `text`-mode entry is marked "(estimated)".
* Labels come from the `ms.*` keys of both dictionaries. Do not store display strings.
* If you add, remove or rename a milestone, update `MS`, `DONE` and `PAIRS` as needed, the milestone select, both i18n dictionaries (`ms.*`), the card tag, `cleanItem`, the Markdown report, the CSV export, the samples, `README.md` and this file.
* Durations are a reporting aid. Do not present them as a performance score or a target.

### 3.6 Export formats
* **Markdown report.** Sections, in order: Key Milestones & Durations, Chronological Timeline, Confirmed Observed Events & IoCs, Context & Potential Notes (Unconfirmed), Decisions, Response Actions, Stakeholder Communications, then Open Items (Guide Template) only when a template is selected. Escape `|` and line breaks in table cells.
* **CSV.** UTF-8 with a BOM, CRLF line endings, every cell in double quotes with `"` doubled. A cell that begins with `=`, `+`, `-`, `@`, a tab or a carriage return must get a leading `'` so a spreadsheet does not run it as a formula. Keep this protection when changing the export. Column headers come from the report language. The linked guide item appears as its question text in the report language.
* Both exports are produced in memory and handed to the user through a download or the clipboard only. They never go anywhere else.

### 3.7 Guide templates
Guide templates help beginners see what is left to record. They are prompts, not procedures.

* **Structure.** `TI` maps an item ID to `[column, category, phase, milestone, CSF reference label]`; the columns are `past`, `now` and `next`. A template is `CORE` plus the `EXTRA` items of the chosen type (`generic`, `malware`, `ransom`, `account`). Keep a template to roughly 10 to 20 items. The ENISA guide warns that over-detailed checklists stop being used.
* **Content rules.** Write questions about what to confirm, decide or record. Do not write technical how-to steps. Do not present one "right" answer to a judgement call such as isolating versus observing, or how to handle a ransom demand; present it as a decision to record, involving legal advice and leadership where relevant. Never hard-code legal deadlines, thresholds or authorities; ask the user to check the latest laws and contracts.
* **Status is derived, not stored.** Recorded if an entry that is not a `CONTEXT_NOTE` carries the item's `slot`; Unknown if only a `CONTEXT_NOTE` does; Not applicable if the user marked it (`state.slotNa`, with an optional reason); otherwise To do. Deleting an entry must never leave a stale status.
* **Linking.** An entry links to at most one item through `slot`. Record and Unknown only prefill the form, and nothing changes until the user saves. Promoting a note keeps its `slot`.
* **CSF labels are references only.** Take them from the outcomes used in NIST SP 800-61r3. Do not describe the templates as implementing or complying with CSF 2.0, SP 800-61r3 or the ENISA guide.
* **Derived views.** The milestone record bar and "Next up" are computed from the timeline on every render. Store nothing for them. "Next up" is the first three `todo` items in template order. Nothing is held back by milestones or stage. The user can set an item aside with Later, which lives in `state.later` (in-memory UI state, not exported, cleared when the template changes, a sample or file is loaded, or everything is cleared). The bar marks ✔ for a milestone with entries (first and last time, count), ○ for none, and ↩ on Closed when a `reopened` entry is later than the latest `closed` one; `reopened` is shown only when it has entries or Closed does. Do not add "next step" arrows or order warnings. Clicking a step only prefills the form; it must not save anything.
* **CSF descriptions.** `CSFD` holds a short paraphrased description for every CSF ID used in `TI`, in both languages. A new ID needs both.
* **Changing items or templates.** Update `TI`, `CORE` and `EXTRA`, `TPLT` and `CSFD` in both languages, the `tpl.*` template-name keys, the samples if relevant, `README.md` and this file.

## 4. Internationalisation

* English (`en`) is the default; Japanese (`ja`) is the second language.
* Every visible string comes from the `i18n` dictionary through `data-i18n` (text) or `data-i18n-ph` (placeholder). No hard-coded UI text in HTML or JS templates. The only exception is the names of the two languages in the report language selector and the language toggle, which are always shown in their own language.
* Any new key must exist in **both** `i18n.en` and `i18n.ja`. The fallback chain is a safety net, not a licence to skip translation.
* The UI language (`lang`, read with `t()`) and the report language (`rlang`, read with `tr()`) are separate. The report language follows the UI language when the UI language changes, and can then be set independently with the report language selector.
* The Markdown report and the CSV use `tr()` only, so a report is written in one language and never mixes two. Report strings live in the `r.*` keys, plus the shared `ms.*`, `c.*`, `ph.*` and category keys. User-entered content is never translated.
* Guide template text (a question and a hint for every item) lives in the `TPLT` dictionary and needs an `en` and a `ja` entry for every item; the CSF descriptions live in `CSFD` with the same rule. Template names, column names and status labels are `tpl.*` keys.
* Sample incidents exist per language and are loaded according to the current UI language.

## 5. UI and accessibility

* Keep the interface usable on narrow screens and with the keyboard alone. Buttons are real `<button>` elements, form controls have `<label for>`, toggles use `aria-pressed`, and the modal handles Escape and focus.
* Layout: the incident overview is one line under the header; the right side has three tabs (Timeline, Guide, Report) that follow the ARIA tabs pattern (roving `tabindex`, arrow keys, Home and End). The page scrolls as a whole: do not add inner scroll boxes (`max-height` with `overflow`) to the timeline, guide or report. The current tab (`state.view`) and the open guide list (`state.board`) are in-memory UI state and are not exported.
* The header File menu follows the menu button pattern (`aria-haspopup`, `aria-expanded`, arrow keys, Escape returns focus to the button, a click outside closes it). Clear all stays last, set apart and in the danger colour.
* Below 1024 px the entry form is a bottom sheet opened by the ＋ button: `role="dialog"` with `aria-modal`, focus kept inside, closed by Escape, ✕, the backdrop or a successful add, with focus returned to where it came from. On wide screens the form stays a normal sticky panel.
* Destructive actions (delete, clear all, replace on import) ask for confirmation. Closing the tab with unsaved entries triggers the browser's warning.
* Do not rely on colour alone to convey category, milestone or state. The milestone tag carries a flag symbol and its text label, and every guide status has a symbol and a text label.
* The N/A reason uses `window.prompt`, like `confirm`, which already asks for confirmation elsewhere. Keep such dialogs short and never block on anything but a direct user action.

## 6. Verification before you finish

Run these from the repository root and fix anything unexpected.

```sh
# Must print nothing (no network, no persistence, no dynamic code, no URLs):
rg -n -i "fetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|serviceWorker|localStorage|sessionStorage|indexedDB|openDatabase|document\.cookie|\beval\(|new Function|document\.write|https?://" index.html

# Must print nothing (no inline event handlers):
rg -n -i "\son(click|change|input|load|error|submit)\s*=" index.html
```

Run the smoke test and make it pass. Add a check to it when you add or change behaviour.

```sh
npm install --no-save playwright && npx playwright install chromium   # once
node tests/smoke.mjs
```

Then check by hand whatever the smoke test does not cover:

- [ ] The page opens from `file://` with an empty console and no network requests.
- [ ] Add, edit, delete and filter work for **all five** categories and all three time modes.
- [ ] Promote a note to an Observed Event: cancel keeps the note; save converts it, keeping the timestamp (and the milestone, if any).
- [ ] Save JSON → reload → Load JSON restores entries, milestones and meta. Schema version 1 and 2 files still load.
- [ ] Malformed JSON, a wrong schema and a hostile file (script tags, `onerror`, odd IDs, phases and milestones) are rejected or neutralised, and the existing state is untouched.
- [ ] Milestones: tag entries and check the card tags and the Key Milestones & Durations section. A milestone with several entries shows first, last and count; durations run from the first record and show a second figure to the last record; a range counts at its end for completion milestones; a `text`-mode time is marked as estimated; an overlapping or negative interval is shown as a number with the neutral note; and a report with no milestones still renders.
- [ ] Markdown report: all sections present, `|` and line breaks escaped, tables well-formed, unconfirmed notes in their own section.
- [ ] Report language: English and Japanese reports are each fully in one language, including headers, milestone names, notes and footer. Changing the UI language moves the report language with it, and the selector can then override it.
- [ ] CSV: opens in a spreadsheet with Japanese text intact, one row per entry, and a summary that starts with `=` is not run as a formula.
- [ ] Guide: all four templates render in both languages. Record prefills category, phase and milestone and links the entry on save; Unknown creates a note; N/A keeps its reason; deleting a linked entry reopens the item; statuses and progress survive Save JSON → Load JSON; the report's Open Items section lists unrecorded items and is absent when no template is selected; a hostile `slot` or `template` value in a JSON file is neutralised.
- [ ] Milestone record bar and Next up: the bar shows ✔ and ○ (with ranges and counts for repeated milestones, and a `text`-mode time shown with `~`), shows ↩ on Closed after a later Reopened entry, and shows no order warning; clicking a step opens the form without saving; Next up shows three unstarted items in template order with nothing held back, Later skips an item and Restore skipped brings it back, and the empty message appears when nothing is left; every CSF label has a description in both languages.
- [ ] Layout: tabs, File menu and the guide's Show all items work with the mouse and the keyboard; on a phone-sized screen the ＋ button opens the sheet, the sheet traps focus and closes as described, and nothing scrolls sideways.
- [ ] Both languages render fully (UI, cards, phase names, milestone names, samples, empty state, confirmations).
- [ ] No new i18n keys are missing from either dictionary.

## 7. Documentation

When behaviour, schema or security properties change, update `README.md` in the same change. Do not describe features that do not exist, and do not overstate security: state limits plainly (see "Limits of this design" in the README).

## 8. Working style

* Make the smallest change that solves the problem; do not refactor unrelated code.
* Explain security-relevant decisions in the change description.
* If a request conflicts with section 1, stop and ask instead of working around it.
