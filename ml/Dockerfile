# The ML service (FastAPI) as a container, for Cloud Run and Docker Compose.
FROM python:3.14-slim

# MISE_ENV=production: /docs and /openapi.json are switched off (app/main.py).
# No .pyc files, logs written out at once, no pip cache kept in the image.
ENV MISE_ENV=production \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# The packages first, the code second: Docker keeps the installed packages (the
# slow step) and reuses them as long as requirements.txt has not changed.
COPY requirements.txt .
RUN pip install -r requirements.txt

COPY app ./app

# Run as a normal user, never as root. COPY keeps the files' permissions from
# your computer, which can be "owner only" (root here), so make the code readable
# by everyone (a+rX: read, plus enter folders). It stays owned by root, so the
# service can read its code but not change it.
RUN useradd --system --no-create-home mise \
 && chmod -R a+rX /app
USER mise

# Cloud Run says which port to listen on in $PORT (8080); 8080 when it is not set.
# exec: uvicorn itself gets the stop signal and shuts down cleanly.
EXPOSE 8080
CMD exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8080}"
