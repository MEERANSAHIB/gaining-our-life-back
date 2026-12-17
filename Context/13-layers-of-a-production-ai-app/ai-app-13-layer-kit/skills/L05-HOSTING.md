# L05 Hosting & Deployment Skill

> Docker + docker-compose locally; backend and worker on Railway/Render; frontend on Vercel/Netlify. Three environments, separate secrets, one-click rollback.

---

## Rules

- Three environments: `development` (laptop), `preview` (per PR), `production` (main branch).
- Each environment has its own database, Redis and API keys. Preview NEVER points at the production DB.
- Secrets live in the host's environment settings. `.env` is git-ignored; `.env.example` lists every variable with empty values.
- Containers run as a non-root user and listen on `$PORT`.
- Long AI work runs in the worker service, never inside a web request with a short timeout.
- Custom domain + HTTPS for production. Know where the rollback button is.

---

## backend/Dockerfile

```dockerfile
FROM python:3.12-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends build-essential libpq-dev && rm -rf /var/lib/apt/lists/*
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
RUN useradd -m appuser && chown -R appuser /app
USER appuser
ENV PORT=8000
CMD ["sh", "-c", "alembic upgrade head && gunicorn app.main:app -c gunicorn.conf.py --bind 0.0.0.0:${PORT}"]
```

The worker uses the same image with `command: arq worker.WorkerSettings`.

`backend/gunicorn.conf.py` (L05 creates it; L11 tunes it through WIRING):

```python
import multiprocessing, os
worker_class = "uvicorn.workers.UvicornWorker"
workers = int(os.getenv("WEB_CONCURRENCY", max(2, multiprocessing.cpu_count())))
timeout = 120          # long enough for streamed AI replies
graceful_timeout = 30
keepalive = 5
```

---

## frontend/Dockerfile

```dockerfile
FROM node:20-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ARG VITE_API_URL
ENV VITE_API_URL=$VITE_API_URL
RUN npm run build

FROM nginx:1.27-alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
```

`nginx.conf`: SPA fallback (`try_files $uri /index.html`) and long cache headers for `/assets/*` (hashed filenames).

---

## docker-compose.yml

```yaml
services:
  db:
    image: pgvector/pgvector:pg16
    environment: { POSTGRES_USER: app, POSTGRES_PASSWORD: app, POSTGRES_DB: app }
    ports: ["5432:5432"]
    volumes: [pgdata:/var/lib/postgresql/data]
    healthcheck: { test: ["CMD-SHELL", "pg_isready -U app"], interval: 5s, retries: 10 }
  redis:
    image: redis:7-alpine
    ports: ["6379:6379"]
  backend:
    build: ./backend
    env_file: .env
    environment:
      DATABASE_URL: postgresql+asyncpg://app:app@db:5432/app
      REDIS_URL: redis://redis:6379/0
    ports: ["8000:8000"]
    depends_on: { db: { condition: service_healthy }, redis: { condition: service_started } }
  worker:
    build: ./backend
    command: arq worker.WorkerSettings
    env_file: .env
    environment:
      DATABASE_URL: postgresql+asyncpg://app:app@db:5432/app
      REDIS_URL: redis://redis:6379/0
    depends_on: [db, redis]
  frontend:
    build: { context: ./frontend, args: { VITE_API_URL: http://localhost:8000 } }
    ports: ["3000:80"]
volumes: { pgdata: {} }
```

`docker-compose.dev.yml` mounts source folders and runs `uvicorn --reload` and `npm run dev`.

---

## Deploy Configs

```
deploy/
├── render.yaml        # web (backend), worker, Redis; envVars with sync: false for secrets
├── railway.json       # alternative: build + start commands, healthcheck path /health (L11 switches to /ready)
└── vercel.json        # frontend: SPA rewrites, VITE_API_URL per environment
```

---

## docs/DEPLOY.md (write this)

1. Environment matrix: which DB, Redis, keys and URL per environment.
2. First deploy steps for backend, worker, frontend, domain + DNS.
3. How previews are created (per PR) and where their env vars live.
4. How to roll back on each host (button location + CLI command).
5. Post-deploy smoke test: `/health`, `/ready`, login, one AI call.

---

## Definition of Done (L05)

- [ ] `docker compose up --build` runs db, redis, backend, worker, frontend
- [ ] `gunicorn.conf.py` present; non-root containers; backend binds `$PORT`; migrations run on start
- [ ] `.env.example` complete; `.env` in `.gitignore`
- [ ] Deploy configs for backend + worker + frontend exist
- [ ] `docs/DEPLOY.md` has the environment matrix, rollback steps and smoke test
- [ ] Preview and production use separate databases and keys
