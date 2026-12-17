# L03 Database & Storage Skill

> PostgreSQL + SQLAlchemy 2 (async) + Alembic + pgvector. Files in object storage, paths in the database.

---

## Rules

- Every user-owned table has `user_id` (FK, indexed, NOT NULL).
- UUID primary keys for anything exposed in URLs.
- Schema changes only through Alembic migrations, committed to Git.
- Files (PDF, images, audio) go to S3/R2/Supabase Storage. The DB stores `storage_key`, `mime`, `size_bytes`.
- Index every column used in `WHERE`, `JOIN` or `ORDER BY` on large tables.
- `usage_events` table is mandatory (L09 writes to it).

---

## Structure

```
backend/app/
├── database.py        # async engine, session, get_db
└── models/
    ├── base.py        # Base, TimestampMixin, OwnedMixin
    ├── user.py        # User, RefreshToken (fields defined with L04)
    ├── usage.py       # UsageEvent
    ├── document.py    # Document, DocChunk (if RAG)
    └── <module>.py
backend/alembic/
```

---

## database.py

```python
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from app.config import settings

engine = create_async_engine(
    settings.DATABASE_URL,
    pool_size=5, max_overflow=10, pool_pre_ping=True, pool_recycle=1800,   # L11 tunes these
)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False)

async def get_db():
    async with SessionLocal() as session:
        yield session
```

---

## Base Mixins

```python
# models/base.py
import uuid
from datetime import datetime
from sqlalchemy import DateTime, ForeignKey, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

class Base(DeclarativeBase): ...

class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

class UUIDMixin:
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)

class OwnedMixin:
    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
```

---

## Usage Events (mandatory)

```python
# models/usage.py
class UsageEvent(Base, UUIDMixin, OwnedMixin):
    __tablename__ = "usage_events"
    feature: Mapped[str] = mapped_column(String(64))
    model: Mapped[str] = mapped_column(String(64))
    input_tokens: Mapped[int] = mapped_column(default=0)
    output_tokens: Mapped[int] = mapped_column(default=0)
    cost_inr: Mapped[float] = mapped_column(Numeric(10, 4), default=0)
    cached: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    __table_args__ = (Index("ix_usage_user_day", "user_id", "created_at"),)
```

---

## RAG Tables (only if INITIAL.md uses documents)

```python
from pgvector.sqlalchemy import Vector

class Document(Base, UUIDMixin, OwnedMixin, TimestampMixin):
    __tablename__ = "documents"
    title: Mapped[str] = mapped_column(String(255))
    storage_key: Mapped[str] = mapped_column(String(512))   # path in object storage, never the file
    mime: Mapped[str] = mapped_column(String(100))
    size_bytes: Mapped[int]
    status: Mapped[str] = mapped_column(String(20), default="pending")  # pending|indexed|failed

class DocChunk(Base, OwnedMixin):
    __tablename__ = "doc_chunks"
    id: Mapped[int] = mapped_column(primary_key=True)
    document_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"), index=True)
    content: Mapped[str] = mapped_column(Text)
    embedding: Mapped[list[float]] = mapped_column(Vector(1536))
```

Migration must run `CREATE EXTENSION IF NOT EXISTS vector;` and create an HNSW index:

```python
op.execute("CREATE EXTENSION IF NOT EXISTS vector")
op.execute("CREATE INDEX ix_chunks_embedding ON doc_chunks USING hnsw (embedding vector_cosine_ops)")
```

Similarity search is ALWAYS filtered by owner:

```python
stmt = (select(DocChunk).where(DocChunk.user_id == user_id)
        .order_by(DocChunk.embedding.cosine_distance(query_vec)).limit(5))
```

---

## Alembic

```bash
cd backend
alembic init -t async alembic
# alembic/env.py: from app.models import Base; target_metadata = Base.metadata; read DATABASE_URL from settings
alembic revision --autogenerate -m "initial"
alembic upgrade head
```

---

## Object Storage Helper

```python
# app/db/storage.py  (boto3 works for S3, R2 and MinIO)
import boto3
from app.config import settings

s3 = boto3.client("s3", endpoint_url=settings.STORAGE_ENDPOINT or None)

def presigned_upload(key: str, mime: str, expires: int = 600) -> str:
    return s3.generate_presigned_url("put_object", Params={"Bucket": settings.STORAGE_BUCKET, "Key": key, "ContentType": mime}, ExpiresIn=expires)
```

Keys are namespaced by owner: `users/{user_id}/docs/{uuid}.pdf`.

---

## Definition of Done (L03)

- [ ] All models created; every user-owned table has indexed `user_id`
- [ ] `usage_events` table exists with `(user_id, created_at)` index
- [ ] Alembic initial migration generated and `alembic upgrade head` succeeds on an empty DB
- [ ] No file blobs in the DB; storage keys namespaced per user
- [ ] pgvector extension + HNSW index if RAG; every vector search filters by owner
- [ ] Pool settings configured; `get_db` yields async sessions
