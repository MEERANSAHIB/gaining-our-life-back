# L06 Cloud & Compute Skill

> Web requests stay short; heavy AI work runs in an `arq` worker on Redis. Model APIs by default, GPUs only when the math says so.

---

## Rules

- Anything that can take more than ~20 seconds (document indexing, bulk generation, multi-step agents) is a background job.
- The API enqueues the job and returns `202 Accepted` with a `job_id`; the frontend polls or streams job status.
- Jobs are idempotent (safe to retry) and have a timeout and max retries.
- Jobs receive ids, not big payloads; they load data from the DB themselves.
- Deploy region close to users (default `ap-south-1` Mumbai) and set budget alerts on every cloud + AI account.
- No GPUs unless `INITIAL.md` justifies self-hosting (volume, privacy, cost) in writing.

---

## Structure

```
backend/
├── worker.py               # arq WorkerSettings (entrypoint)
└── app/workers/
    ├── queue.py            # get_pool(), enqueue()
    ├── jobs.py             # job functions
    └── router.py           # GET /jobs/{job_id} status (wired by Orchestrator)
```

---

## worker.py

```python
from arq.connections import RedisSettings
from app.config import settings
from app.workers.jobs import index_document, generate_bulk

class WorkerSettings:
    functions = [index_document, generate_bulk]
    redis_settings = RedisSettings.from_dsn(settings.REDIS_URL)
    max_jobs = 10
    job_timeout = 600          # seconds
    max_tries = 3
    keep_result = 3600
```

---

## queue.py

```python
from arq import create_pool
from arq.connections import ArqRedis, RedisSettings
from app.config import settings

_pool: ArqRedis | None = None

async def get_pool() -> ArqRedis:
    global _pool
    if _pool is None:
        _pool = await create_pool(RedisSettings.from_dsn(settings.REDIS_URL))
    return _pool

async def enqueue(func: str, *args: object, job_id: str | None = None) -> str:
    pool = await get_pool()
    job = await pool.enqueue_job(func, *args, _job_id=job_id)   # same job_id = no duplicate
    return job.job_id if job else (job_id or "")
```

---

## jobs.py (example: RAG indexing)

```python
import structlog
from app.database import SessionLocal
from app.models.document import Document

log = structlog.get_logger()

async def index_document(ctx: dict, document_id: str) -> dict:
    async with SessionLocal() as db:
        doc = await db.get(Document, document_id)
        if doc is None or doc.status == "indexed":
            return {"skipped": True}                     # idempotent
        try:
            text = await load_text_from_storage(doc.storage_key)
            chunks = split_text(text, size=800, overlap=100)
            vectors = await embed_batch(chunks)          # batched embedding calls
            await save_chunks(db, doc, chunks, vectors)
            doc.status = "indexed"
        except Exception:
            doc.status = "failed"
            log.exception("index_failed", document_id=document_id)
            raise                                        # arq retries up to max_tries
        finally:
            await db.commit()
    return {"chunks": len(chunks)}
```

---

## Enqueue From an Endpoint

```python
@router.post("/documents/{doc_id}/index", status_code=202)
async def start_index(doc_id: UUID, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    await document_service.get_owned(db, doc_id, user.id)
    job_id = await enqueue("index_document", str(doc_id), job_id=f"index:{doc_id}")
    return {"job_id": job_id, "status": "queued"}
```

## Job Status Router

```python
# app/workers/router.py
from arq.jobs import Job, JobStatus

@router.get("/jobs/{job_id}")
async def job_status(job_id: str, user: User = Depends(get_current_user)):
    job = Job(job_id, await get_pool())
    status = await job.status()
    result = await job.result(timeout=0) if status == JobStatus.complete else None
    return {"job_id": job_id, "status": status.value, "result": result}
```

Job ids include the owning resource id, and the status endpoint checks ownership of that resource before returning results.

---

## Compute Decision Table (put the chosen row in the PRP)

| Workload | Runs on |
|----------|---------|
| API requests, streaming AI replies | web service (gunicorn + uvicorn workers) |
| Indexing, bulk generation, long agents | `worker` service (arq) |
| Scheduled tasks (cleanup, digests) | arq `cron_jobs` in WorkerSettings |
| Self-hosted open models | only with written justification: Modal / RunPod / GPU VM |

---

## Definition of Done (L06)

- [ ] `worker.py` runs with `arq worker.WorkerSettings` locally and in compose
- [ ] Every long task is a job: idempotent, timeout, retries, failure status saved
- [ ] Endpoints return 202 + job_id; `/jobs/{id}` status checks ownership
- [ ] Region chosen and written in `docs/DEPLOY.md`; budget alerts listed there
- [ ] No GPU resources unless justified in the PRP
