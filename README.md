# PatternLab

## Introduction to the Problem

Hi everyone, I'm a self-funded international student in Taiwan. I teach English part-time to pay for my studies and living expenses.

Over the years, I noticed that many of my students made similar types of errors when forming English sentences. I observed that learners often think in their first language when putting together sentences in English, which leads to recurring error patterns among speakers of the same mother tongue. In linguistic research, this well-documented phenomenon is known as ***L1 transfer*** (or ***first-language transfer***).

For example, a learner might write “I very like watching movies,” which is grammatically incorrect in English. In Mandarin, 「很」 (meaning “very”) can go before 「喜歡」 (meaning “like”) to emphasize degree. However, we cannot use very to modify a verb in English. So it's okay to say 「很」 + 「喜歡」in Mandarin, but we cannot say "very" + "like" (or any verb, really) in English.

I built PatternLab for my undergraduate thesis to help learners understand patterns like this and hopefully help address the problem at its root. It marks and analyzes one error at a time, breaks down the underlying grammar principles, traces how first-language habits may have shaped the mistake, and offers a correction with bilingual explanations in English and Traditional Chinese.

## How it works

PatternLab uses a two-model pipeline to diagnose errors, suggest corrections, and deliver bilingual tutoring feedback:

1. **Model 1 (Error Diagnosis Model):** Checks whether a sentence contains an error, identifies what type of error it is, and locates where it is in the sentence. It uses a frozen RoBERTa encoder paired with a bidirectional LSTM with attention trained from scratch.
2. **Model 2 (Tutoring Model):** Takes the sentence, error type, and error location from Model 1 to suggest a correction and generate a bilingual explanation in English and Traditional Chinese. It is a Qwen3.5-4B model fine-tuned with LoRA.

```mermaid
flowchart LR
    input(["English sentence"])
    diagnosis["<b>Model 1</b><br/>Diagnosis"]
    noError(["No target error"])
    tutor["<b>Model 2</b><br/>Tutoring"]
    feedback(["Correction +<br/>bilingual explanation"])

    input --> diagnosis
    diagnosis --> noError
    diagnosis -->|"Sentence + diagnosis"| tutor
    tutor --> feedback

    classDef inputStyle fill:#f1f5f9,stroke:#64748b,color:#0f172a
    classDef diagnosisStyle fill:#dbeafe,stroke:#2563eb,color:#172554,stroke-width:2px
    classDef tutorStyle fill:#ede9fe,stroke:#7c3aed,color:#2e1065,stroke-width:2px
    classDef feedbackStyle fill:#ccfbf1,stroke:#0f766e,color:#134e4a
    class input inputStyle
    class noError inputStyle
    class diagnosis diagnosisStyle
    class tutor tutorStyle
    class feedback feedbackStyle
```

*Note: This diagram is an oversimplification of the architecture and is only meant to give readers a high-level overview of how things flow behind the scenes.*

The repository includes the [Model 1 training notebook](01_model1_training.ipynb) and the [Model 2 fine-tuning notebook](02_model2_finetuning.ipynb). Rerunning them requires the private prepared datasets that are withheld from this repository.

## Project timeline (before and during the hackathon):

**Before the hackathon (months of work)**
1. Collected dataset of real errors by Taiwanese learners needed for training Model 1 and Model 2.
2. Cleaned, preprocessed, and prepared dataset for Model 1 training. (This took forever.)
3. Finished Model 1 training and saved best checkpoint.
4. Began preparing dataset for Model 2.

**During the hackathon**
1. Finalized Model 2 dataset for fine-tuning.
2. Finished Model 2 fine-tuning.
3. Built site and web interface for PatternLab.
4. Integrated both models into web interface and verified end-to-end functionality.
5. Deployed full application (web interface and both models) to Google Cloud.
6. Conducted comprehensive performance evaluation across Model 1 and Model 2. (More relevant for thesis, not really relevant for hackathon.)

## Setup

> [!IMPORTANT]
> **The public setup runs PatternLab in sample mode.** It uses built-in sentences and prewritten feedback. The trained Model 1 checkpoint and Model 2 adapter have not been publicly released.
>
> **Live inference is available in [Writing Lab on Google Cloud Run](https://patternlab-qvpfuytmia-as.a.run.app/writing).** You can submit your own sentence there without signing in. Please note that I am paying for this Google Cloud deployment out of pocket, so if possible, please refer to the demo video instead and avoid using the live site unless needed, as it is expensive to run.

Install Python 3.11 or later. From the repository root, create a virtual environment, install the web dependencies, and start the app.

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install fastapi pydantic jinja2 uvicorn
python -m web --sample
```

Open `http://127.0.0.1:8000/writing` and select a built-in example.

## Third-party dependencies and services

| Area | Dependencies and services |
| --- | --- |
| Web app | **FastAPI** handles web requests, **Pydantic** validates data, **Jinja2** renders HTML templates, and **Uvicorn** serves the app. |
| Model training and inference | **PyTorch** and **Hugging Face Transformers** support model training and inference. Model 2 uses **Accelerate** to support training and **PEFT** to fine-tune and load the LoRA adapter. |
| Base models | Model 1 uses **FacebookAI RoBERTa-base** as its frozen encoder. Model 2 uses **Qwen3.5-4B** as its base language model. Both are distributed through **Hugging Face Hub**. |
| Build and deployment | **Docker** packages the app. **Google Cloud Build** builds the container image, **Artifact Registry** stores it, and **Cloud Run** serves the app. **Cloud Storage** holds the checkpoint, adapter, and base model files used by the deployment. |

## Limitations

- **One error per sentence:** PatternLab v1 is designed and trained to diagnose a single target error in a sentence. If a sentence contains multiple errors, model behavior is unpredictable. It may fix only one error, produce an unexpected edit, or abstain.
- **Seven error categories only:** Version 1 is not a general-purpose grammar checker. It only detects and explains these seven L1-transfer error categories:

| # | Error category | Incorrect | Corrected |
| --- | --- | --- | --- |
| 1 | **Missing `a` / `an`** | *Mia bought notebook.* | *Mia bought **a** notebook.* |
| 2 | **Missing `be`-verb** | *The room quiet.* | *The room **is** quiet.* |
| 3 | **Degree-adverb misuse** | *I very enjoy this class.* | *I **really** enjoy this class.* |
| 4 | **Uninflected past tense** | *Yesterday, we watch a film.* | *Yesterday, we **watched** a film.* |
| 5 | **Missing plural `-s`** | *I packed three pencil.* | *I packed three **pencils**.* |
| 6 | **Subject-verb agreement** | *My sister collect stamps.* | *My sister **collects** stamps.* |
| 7 | **Missing `to`** | *We plan visit the museum.* | *We plan **to** visit the museum.* |
