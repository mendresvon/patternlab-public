# PatternLab Web App

PatternLab uses FastAPI, Jinja2, CSS, and JavaScript.
The pages and practice features work without model weights. Live sentence diagnosis requires configured private model artifacts (public access to the hosted Cloud Run GPU service is temporarily paused).
The app needs no database, frontend framework, or frontend build.

## Start from a clean checkout

Use Python 3.11 or later. From the repository root, install the web dependencies (`web/requirements.txt`) and start **SAMPLE** mode:

```sh
python -m pip install -r web/requirements.txt
python -m web --sample
```

Open <http://127.0.0.1:8000/writing>. A banner identifies SAMPLE mode across the site.
Only exact sample sentences match. New or edited text receives a no-sample message.
Never serve the repository root as a static folder or enable directory listings.

## Writing Lab modes

- **SAMPLE (`--sample`)**: Uses built-in invented sentences and prewritten bilingual feedback.
- **LIVE (default)**: Calls the shared diagnosis service when private model artifacts are configured (`--checkpoint`, `--adapter`). Without a service, valid submissions return HTTP 503 with an unavailable message. LIVE never substitutes a sample answer.

## Test

With `pytest<9.2` and `httpx` installed alongside `web/requirements.txt` (`python -m pip install "pytest<9.2" httpx`):

```sh
python -m pytest web/tests -q
```

*(Service-backed tests in `web/tests/test_service_adapter.py` and the two NDJSON streaming tests in `web/tests/test_web.py` skip automatically when the withheld model package is not installed.)*

The JavaScript and Cloudflare Worker tests need Node 18 or later and no additional packages. To build the Worker static bundle (`cloudflare-worker/public/` and `cloudflare-worker/generated/questions.js`) and run the full JS suite (requires `httpx` alongside `web/requirements.txt`):

```sh
python scripts/build_cf_assets.py
node --test web/tests/test_progress.cjs web/tests/test_practice.cjs web/tests/test_writing.cjs cloudflare-worker/test_worker.mjs
```

Node runs tests only. The FastAPI web application needs no Node build step.

## Implemented

### Pages and lessons

Home introduces the project, shows a labeled teaching example, and links to Practice and Writing Lab.
It also shows local progress and suggested or recent topics.
All pages share local pixel artwork, green buttons, visible keyboard focus, and reduced-motion support.
The layout adapts to different screen widths and includes skip navigation.

Practice has seven bilingual lessons, with two before/after examples and a cautious Mandarin comparison in each.
It provides 56 original reviewed questions: four choice and four fill-in questions per category.
Each round selects five unique questions in Python: three choice and two fill-in.

Answer keys stay on the server until a check.
Typed grading trims outer whitespace and ignores case. It accepts no guessed synonyms or spelling variants.
The first checked answer locks. Results show the score, XP, missed questions, and replay.
An unfinished round earns no progress.

### Progress

Completed rounds save one summary in `patternlab.progress.v1`, with no answer text.
The dashboard validates summaries, removes duplicate IDs, and calculates accuracy from total answers.
XP equals ten times the correct-answer count. Empty accuracy displays `-`.

Blocked or damaged storage shows a notice. The app preserves damaged data and does not claim a successful save.
Reset requires confirmation. Cancellation keeps the data.
Other tabs refresh when progress changes. Browsing a topic creates no session or XP.

### Writing Lab

Writing Lab provides a character counter, loading state, duplicate-submit protection, result messages, correction copy, and related practice.
It keeps input after validation or network errors. It saves no sentences and awards no XP.
The web limit is 500 Unicode code points; the tokenizer has a separate limit.

Highlights use Unicode character positions. A caret marks a missing word.
Sentence text is displayed as text, never as HTML.
Learners see both Traditional Chinese and English explanations side-by-side.
The shared service handles the real models. SAMPLE fixtures cover the main result states.

Pages render without the models. Public files are isolated, 404 pages use the site design, and `/health` reports actual readiness.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the request flow and limitations.
