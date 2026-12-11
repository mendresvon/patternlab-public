# PatternLab

Two-stage NLP pipeline and bilingual web app diagnosing Mandarin-to-English L1 transfer errors with RoBERTa + BiLSTM-Attention and LoRA fine-tuned Qwen3.5-4B.

[Demo Video](https://youtu.be/IzkqzIsHQ6M) · [Portfolio](https://von-mendres-portfolio.vercel.app/#work)

![PatternLab bilingual grammar diagnosis interface](docs/patternlab.jpg)

## Context

While teaching English part-time in Tainan to fund my undergraduate studies, I kept seeing the same mistakes come up when students structured English sentences using Mandarin grammar habits. In linguistics, this is known as L1 (first-language) transfer. For example, a learner might write *"I very like watching movies"* because Mandarin allows 「很」 (*very*) directly before 「喜歡」 (*like*), whereas English does not allow *very* to modify a verb directly.

I built PatternLab for my undergraduate thesis to help learners spot these patterns and understand why they happen. Given a sentence, it identifies one target error at a time, isolates the exact span, explains the underlying grammar rule alongside the Mandarin contrast in English and Traditional Chinese, and links straight into targeted practice exercises.

Version 1 covers seven Mandarin-to-English L1 transfer categories (a next version covering errors outside these seven is currently in progress):

| # | Category | Incorrect | Corrected |
| --- | --- | --- | --- |
| 1 | **Missing `a` / `an`** | *Mia bought notebook.* | *Mia bought **a** notebook.* |
| 2 | **Missing `be`-verb** | *The room quiet.* | *The room **is** quiet.* |
| 3 | **Degree-adverb misuse** | *I very enjoy this class.* | *I **really** enjoy this class.* |
| 4 | **Uninflected past tense** | *Yesterday, we watch a film.* | *Yesterday, we **watched** a film.* |
| 5 | **Missing plural `-s`** | *I packed three pencil.* | *I packed three **pencils**.* |
| 6 | **Subject-verb agreement** | *My sister collect stamps.* | *My sister **collects** stamps.* |
| 7 | **Missing `to`** | *We plan visit the museum.* | *We plan **to** visit the museum.* |

## How it works

PatternLab pairs a specialized diagnostic sequence model with a constrained LLM tutoring generator inside a FastAPI web application:

- **Model 1 (Error diagnosis):** A frozen `FacebookAI/roberta-base` encoder feeds a bidirectional LSTM (`hidden_size=128`, dropout `0.2`, max length `256`) with attention pooling and three linear heads that jointly predict error presence, 7-way category, and exact character span (`start <= end`, where `start == end` marks an insertion point).
- **Model 2 (Bilingual tutoring):** `Qwen/Qwen3.5-4B` fine-tuned in BF16 with LoRA (`r=16`, `lora_alpha=32`, `lora_dropout=0.05` across attention and MLP projections) on 1,015 triplets from EFCAMDAT Taiwanese-learner writing plus synthetic examples for sparse categories. Given the sentence, predicted category, and span, it decodes greedily (`enable_thinking=False`) into strict JSON containing the replacement edit and bilingual explanations. A deterministic contract validator checks that the edit stays on the exact predicted span, adds at most one word over the original span, produces valid spacing, and includes Traditional Chinese text before anything is shown to the learner.
- **Web app and serving:** A FastAPI and Jinja2 interface with vanilla JavaScript and CSS (no database or frontend build step) runs in Docker on Google Cloud Run (NVIDIA L4 GPU), loading the Model 1 bundle and Qwen LoRA adapter from Google Cloud Storage. A Cloudflare Worker sits in front to serve static pages and the 56-question Practice API at the edge while proxying `/api/diagnose` (with NDJSON progress streaming) and `/health` to Cloud Run.

```mermaid
flowchart LR
    U["Learner Browser"] --> W["Cloudflare Worker"]
    W -->|"Static pages & Practice API"| P["7 Lessons + 56 Practice Questions"]
    W -->|"/api/diagnose (NDJSON)"| API["FastAPI on Cloud Run (GPU)"]
    API --> M1["Model 1: Frozen RoBERTa + BiLSTM-Attention"]
    M1 -->|"Below cutoff"| OK["No target error returned"]
    M1 -->|"Sentence + category + span"| M2["Model 2: Qwen3.5-4B LoRA"]
    M2 --> V["Deterministic Contract Validator"]
    V -->|"Verified JSON"| OUT["Highlighted Edit + Bilingual Analysis"]
```

## Engineering notes

- **Dataset and class balance:** Real learner sentences come from the Taiwanese subset of EFCAMDAT (29,565 writings across 4,217 learners; 197,294 sentences), filtered by rule matching, two-screener agreement, and clear-cue checks into 5,462 real single-error and clean records across learner-disjoint splits. Because real-only training (`real-v11`) had only 27 past-tense positives and zero degree-adverb positives, `mixed-v13` supplements sparse categories with injected synthetic errors to balance training at 800 positives per category (11,200 train, 1,288 validation, and 1,530 test records: 698 real plus 832 synthetic).
- **Model 1 held-out evaluation (3-seed mean on 374 verified real gold sentences):** `mixed-v13` reached 95.9% +/- 0.2% complete diagnosis accuracy (detection, category, and exact span; the deployed seed 1 checkpoint scored 359/374, 96.0%), 97.7% +/- 0.3% detection F1, 98.4% +/- 0.2% category macro-F1, 97.8% +/- 0.4% exact span match, and a 2.0% +/- 0.7% false-flag rate. This outperforms real-only training (`real-v11`: 86.9% +/- 2.1% complete diagnosis, 74.5% +/- 4.6% macro-F1, 6.4% +/- 1.0% false flags) and a frozen-RoBERTa logistic regression baseline trained on `mixed-v13` (94.9% detection F1, 92.9% category accuracy, no span localization). On the 180-sentence challenge set of hard positives and grammatical look-alikes, `mixed-v13` scored 94.4% +/- 0.6% complete diagnosis with 4.1% +/- 1.1% false flags. Missing `to` across an intervening object remains the lowest-recall category on gold (89.9%).
- **Detection cutoff vs. calibration:** Model 1's sigmoid output is uncalibrated (the optional `min_probability` abstention gate is disabled by default). Instead, the detection threshold is tuned on validation detection F1 and saved inside `model1.pt` (`0.299` for deployed `mixed-v13` seed 1).
- **Model 2 held-out evaluation (123 real validation triplets, given reference category and span):** Fine-tuned `Qwen3.5-4B` v6 emitted 123/123 valid JSON edits at the supplied span, 122/123 passed the service validator, and 121/123 (98.4%) matched the exact reference correction, compared with 37/123 for base `Qwen3.5-4B` (which failed the JSON format on 63 cases). In a single AI explanation audit (Codex), 101/123 explanations (82.1%) had no flagged issues and 22 were flagged (mostly inaccurate Mandarin contrasts or rule phrasing).
- **Architecture trade-offs:** Keeping `roberta-base` frozen cuts training time and limits overfitting on categories with scarce real examples. Decoupling span detection from LLM generation lets the contract validator block any out-of-span or spacing-invalid edit before it reaches the user.

## Project layout

```text
patternlab-public/
├── 01_model1_training.ipynb    # Reference Model 1 training and bundle export notebook
├── 02_model2_finetuning.ipynb  # Qwen3.5-4B v6 BF16 LoRA fine-tuning notebook (Colab L4)
├── Dockerfile                  # Standalone sample-mode container image
├── cloudflare-worker/          # Edge router, Practice API, upstream 503 fallback, Node tests
├── docs/
│   └── patternlab.jpg          # Interface screenshot
├── scripts/
│   └── build_cf_assets.py      # Renders static HTML and exports questions.js for Worker
└── web/                        # FastAPI app, Jinja2 templates, static JS/CSS, tests
    ├── README.md
    ├── ARCHITECTURE.md
    └── requirements.txt
```

## Running locally

A public checkout runs the Writing Lab in **sample mode** using built-in sentences and prewritten bilingual feedback, alongside all seven bilingual lessons and the full 56-question interactive Practice mode.

### Python (3.11+)

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r web/requirements.txt
python -m web --sample
```

Open `http://127.0.0.1:8000` (or `http://127.0.0.1:8000/writing`).

### Docker (sample mode)

```sh
docker build -t patternlab .
docker run --rm -p 8080:8080 patternlab
```

### Tests

With `pytest<9.2` and `httpx` installed alongside `web/requirements.txt` (`python -m pip install "pytest<9.2" httpx`):

```sh
python -m pytest web/tests -q
```

Service-backed tests in [web/tests/test_service_adapter.py](web/tests/test_service_adapter.py) and the two NDJSON streaming tests in [web/tests/test_web.py](web/tests/test_web.py) skip automatically when the withheld model package is absent.

For the JavaScript and Cloudflare Worker suites (Node 18+):

```sh
python scripts/build_cf_assets.py
node --test web/tests/test_progress.cjs web/tests/test_practice.cjs web/tests/test_writing.cjs cloudflare-worker/test_worker.mjs
```

See [web/README.md](web/README.md) and [web/ARCHITECTURE.md](web/ARCHITECTURE.md) for request contracts, validation rules, and browser-storage guarantees.

## Status & boundaries

- **Live GPU inference paused:** Public access to live Writing Lab inference is temporarily paused because the Google Cloud Run L4 GPU deployment is funded personally. Watch the [Demo Video](https://youtu.be/IzkqzIsHQ6M) to see both models running end-to-end, or run the app locally in sample mode.
- **Scope and next version:** Version 1 is not a general grammar checker; it diagnoses one target error per sentence across the seven categories listed above on screened sentences. Work on a next version that handles errors outside those seven categories is currently in progress.
- **Evaluation boundaries:** Gold test labels were verified by one human annotator (with a blind Claude Opus cross-check at 95.6% agreement across 452 unflagged items prior to final filtering), and Model 2 explanation quality was checked by one AI reviewer. No human learner evaluation study has been conducted yet.
- **Withheld artifacts:** Raw EFCAMDAT writings, derived training splits, private model/service Python modules, and trained checkpoints/adapters stay in the private research repository under EFCAMDAT data terms.
