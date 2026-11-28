# PatternLab

PatternLab uses FastAPI, Jinja2, CSS, and JavaScript in the research repository.
The pages and practice features work without model weights. LIVE sentence diagnosis requires the configured models.
The app needs no database, frontend framework, or frontend build.

## Start from a clean checkout

Use Python 3.11 or later. Run from the repository root:

```sh
rtk proxy uv run --extra web python -m web
```

Open <http://127.0.0.1:8000>.
The [demo guide](../docs/demo.md) explains model files, reviewer mode, and the private sentence bank.
Never serve the repository root as a static folder or enable directory listings.

## Writing Lab modes

The default mode is **LIVE**. It calls the shared diagnosis service when model files are configured.
Without a service, valid submissions return HTTP 503 with an unavailable message.
LIVE never substitutes a sample answer.

For a preview with invented, prewritten answers, stop the server and start **SAMPLE** mode:

```sh
rtk proxy uv run --extra web python -m web --sample
```

Open <http://127.0.0.1:8000/writing>. A banner identifies SAMPLE mode across the site.
Only exact sample sentences match. New or edited text receives a no-sample message.
Requests cannot change the mode. Restart without `--sample` to return to LIVE.

## Test

```sh
rtk proxy uv run --extra dev --extra synth --extra web pytest -q
```

The JavaScript tests need Node 18 or later and no additional packages:

```sh
rtk proxy node --test web/tests/test_progress.cjs web/tests/test_practice.cjs web/tests/test_writing.cjs
```

Node runs tests only. The application needs no Node build step.
CI also runs these tests. Default pytest discovery includes `tests/` and `web/tests/`.
To run only web tests, use `rtk proxy uv run --extra dev --extra synth --extra web pytest web/tests -q`.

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
Learners see Chinese. A launch-time reviewer flag adds English.
The shared service handles the real models. SAMPLE fixtures cover the main result states.

Pages render without the models. Public files are isolated, 404 pages use the site design, and `/health` reports actual readiness.

## Deliberate checkpoint boundaries

Checkpoint D connected Writing Lab to the shared service.
The service owns tokenizer limits, alignment, category checks, and bilingual generation validation.
The later [Cloud Run deployment](../deploy/README.md) records a real-model check. Rehearse the final presentation setup separately.

Checkpoint E covers interface polish. Practice scores are learning feedback, not secure exam results.
Leaving an unfinished round discards it. Completed summaries remain in that browser only.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the request flow and limitations.
The product specification is in `docs/patternlab/`.
