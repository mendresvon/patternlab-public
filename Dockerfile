FROM python:3.11-slim-bookworm@sha256:90d117a7f1ef6535dc75831e1a9184725757fede0d4d424d7977fb5429d50610

WORKDIR /app

# GPU generation uses Triton, which compiles CUDA helpers on first use.
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libgomp1 gcc libc6-dev \
    && rm -rf /var/lib/apt/lists/*

COPY web/requirements.txt requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY web/ web/

ENV HF_HUB_CACHE=/models/hub \
    HF_HUB_OFFLINE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1

RUN useradd --uid 10001 --create-home app
USER app
EXPOSE 8080

ENTRYPOINT ["python", "-m", "web"]
CMD ["--host", "0.0.0.0", "--port", "8080", "--device", "cuda", \
     "--checkpoint", "/models/model1.pt", "--adapter", "/models/adapter", \
     "--sentence-bank", "/models/bank.jsonl", \
     "--background-model-load"]
