FROM python:3.11-slim-bookworm@sha256:90d117a7f1ef6535dc75831e1a9184725757fede0d4d424d7977fb5429d50610

WORKDIR /app

COPY web/requirements.txt requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY web/ web/

ENV FORWARDED_ALLOW_IPS="*" \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1

RUN useradd --uid 10001 --create-home app
USER app
EXPOSE 8080

ENTRYPOINT ["python", "-m", "web"]
CMD ["--host", "0.0.0.0", "--port", "8080", "--sample"]
