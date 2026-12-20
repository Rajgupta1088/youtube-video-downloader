FROM node:24-bookworm-slim AS runtime
FROM python:3.13-slim-bookworm
COPY --from=runtime /usr/local/bin/node /usr/local/bin/node
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates libstdc++6 && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
COPY python_processor/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && pip check && node --version && python -m yt_dlp --version && python -c "import fastapi, uvicorn" && ffmpeg -version && ffprobe -version
COPY python_processor/main.py .
USER 10001
ENV HOME=/tmp PYTHONDONTWRITEBYTECODE=1
CMD ["sh","-c","exec uvicorn main:app --host 0.0.0.0 --port ${PORT:-10000} --workers 1 --timeout-graceful-shutdown 15 --no-access-log"]
