FROM python:3.12-slim AS builder

WORKDIR /build

COPY requirements.txt .
RUN pip install --no-cache-dir --prefix=/install -r requirements.txt

FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

RUN groupadd --system app \
    && useradd --system --gid app --home-dir /app app

COPY --from=builder /install /usr/local
COPY --chown=app:app config/ ./config/
COPY --chown=app:app controllers/ ./controllers/
COPY --chown=app:app models/ ./models/
COPY --chown=app:app routes/ ./routes/
COPY --chown=app:app utils/ ./utils/
COPY --chown=app:app database.py main.py settings.py ./

USER app

EXPOSE 8000

CMD ["sh", "-c", "exec uvicorn main:app --host 0.0.0.0 --port ${PORT:-8000}"]