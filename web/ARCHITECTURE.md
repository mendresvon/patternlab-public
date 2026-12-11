# PatternLab architecture

## Request flow

```text
Browser GET /, /practice, /practice/{category_id}, /writing
  -> web/app.py -> Jinja2 templates -> semantic HTML and local CSS/JS

Browser POST /api/diagnose {text} (optionally Accept: application/x-ndjson)
  -> Cloudflare Worker (cloudflare-worker/worker.js)
     -> serves static pages and Practice API (/api/practice/*) at the edge
     -> proxies /api/diagnose and /health to Cloud Run (maps upstream 503 HTML to demo_limit_reached)
  -> strict, bounded JSON input (no duplicate keys or silent truncation)
  -> SAMPLE: exact invented fixture only
  -> LIVE: web/service_adapter.py
     -> shared DiagnosisService.diagnose_with_prediction(text)
     -> optional NDJSON generating event before final result payload
     -> {response: unchanged scientific contract, prediction: validated diagnosis}
  -> explicit learner field allowlist
  -> writing.js -> safe text-node highlights or insertion caret
  -> Mandarin + English explanation and correction -> targeted practice
```

The shared service owns both models, tokenizer alignment, uncertainty handling, parsing, and edit validation.
The website calls `load_service()` through `configured_service()`.
It does not contain another detector, parser, threshold tuner, or category gate.
Without configured models, the service stays `None` and diagnosis returns unavailable. Practice remains independent.

The scientific response has eight fields and permits no added category or span fields.
The adapter gets those from the separate validated prediction.
Only a successful response supplies category, kind, edit, correction, and bilingual explanations. Other states leave those fields null.

A model-side `invalid_input` becomes web status `generation_failed / invalid_prediction`.
Only web request validation asks the learner to fix input.
Other statuses, including `InputTooLong`, remain distinct.
Learner responses omit model scores, request IDs, and raw output.
The launch-time `--reviewer` option adds a reviewer-mode banner across pages.

## Launch and readiness

`python -m web` accepts sample, reviewer, bank, checkpoint, adapter, device, and threshold options.
Invalid combinations fail before loading. The default host is 127.0.0.1.
Options pass directly to the shared loader. The app does not search for or train weights.
A lifespan hook loads the service and bank once.

`/health` reports website, practice, and model readiness separately.
It includes the mode, reviewer state, and bank count without private paths.
Background loading exposes `model_loading`. The Writing Lab polls readiness during loading and then updates its display.

One process and a lock allow one GPU diagnosis at a time.
At most two requests wait for up to 30 seconds. A request that cannot obtain the lock returns `generation_failed / service_busy`.
A disconnected waiting caller skips its model call. This leaves worker threads available for page requests.

The browser blocks duplicate submissions and waits up to 65 seconds.
That browser limit does not cancel an active GPU call. The shared service has no hard generation timeout.

## Safe text and privacy

Input accepts at most 500 Unicode code points and preserves exact whitespace.
It rejects invalid UTF-8 scalar values. The character cap is separate from token limits.
Malformed or oversized JSON receives a fixed error without echoing its body.
The service performs the model-specific checks.

`writing.js` uses `Array.from(text)` to interpret Python character positions correctly after characters such as emoji.
It checks mode, text, category, bounds, kind, and exact edit reconstruction.
Text nodes and `mark` elements prevent HTML injection. A visible, accessible caret marks a zero-width edit.
Editing clears old results, including both explanations.
Copy uses the corrected text and provides a manual fallback. Writing saves nothing.

Jinja escapes template values. Only `web/static/` is public.
No checkpoint, JSONL, schema, source folder, or credential is served as a file.
Default logs omit request bodies and generated text. Service logs contain request IDs, statuses, and reasons.
Reviewer mode shows a banner. It is a launch setting, not a request parameter or authentication system.

## Safe sentence bank

`sentence_bank.py` reads a private demonstration sentence-bank JSONL without changing it.
It requires all 85 short, unique sentences: ten per category and fifteen negatives.
If validation fails, no bank is loaded.

The selector receives sentence strings only.
IDs, learner mappings, seeds, reference spans, and corrections stay private.
Selecting a sentence fills the input but does not submit it.
A missing or invalid bank does not affect free input or practice. The bank contributes to no research score.

## Practice and progress

`categories.py` defines the seven IDs and bilingual metadata.
Escaped JSON from Jinja gives JavaScript the same mapping.
`lessons.py` contains the original lessons, two examples each, and Mandarin comparisons.
`practice.py` validates 56 questions and selects five unique questions per round.
It sends public question fields only. A check reveals the answer and explanation.
Typed grading trims outer whitespace and ignores case, without guessing synonyms.

`practice.js` keeps the active round and first attempts in memory.
Successful checks lock answers. Failed requests keep input and add no score.
Five checked answers produce one result and completed summary.
Refreshing or abandoning a round earns no XP. Scores are educational feedback, not secure exam records.

`app.js` validates and deduplicates `patternlab.progress.v1` summaries.
XP is correct answers times ten. Accuracy is total correct divided by total answered.
Empty accuracy is a dash.
Damaged, unknown-version, or partly invalid data blocks writes until a confirmed reset.
Reset removes only this storage key. No answers or sentences persist.
Cross-tab writes are not transactional. Progress is browser-local and is not an authoritative learner record.

## Visual system and dependencies

All pages reuse one original local landscape PNG, with a sky fallback.
Home has a centered introduction. Content uses light overlays, white panels, green raised buttons, and visible focus.
Topic and error pages use a quieter tint.
The app needs no remote fonts, runtime image requests, frontend framework, or build step.
Versioned asset URLs prevent old CSS and JavaScript from remaining in caches after an update.

`web/requirements.txt` lists FastAPI, Pydantic, Jinja2, and Uvicorn (`httpx` and `pytest<9.2` are needed for Python tests).
The public repository runs in sample mode; public access to live Cloud Run GPU inference is temporarily paused.
