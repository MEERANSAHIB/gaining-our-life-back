"""Gunicorn configuration tuned for Render Free Web Service (512 MB RAM, $PORT binding)."""

import os

bind = f"0.0.0.0:{os.getenv('PORT', '8000')}"
worker_class = "uvicorn.workers.UvicornWorker"
# Keep 1 worker by default on 512 MB free instances to avoid OOM; scale via WEB_CONCURRENCY when upgraded.
workers = int(os.getenv("WEB_CONCURRENCY", "1"))
timeout = int(os.getenv("GUNICORN_TIMEOUT", "60"))
graceful_timeout = 30
keepalive = 5
accesslog = "-"
errorlog = "-"
