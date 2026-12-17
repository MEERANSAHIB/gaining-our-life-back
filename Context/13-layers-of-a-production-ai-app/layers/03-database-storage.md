# Layer 3: Database & Storage

The database is your app's long-term memory: users, chats, documents, usage, payments. Pick the right shape for each kind of data, and keep large files in object storage, not in database rows.

### What it is

There are three storage types you will use in almost every AI app. A **relational database** (PostgreSQL, MySQL) stores structured data in tables with rows and columns, linked by keys. **Object storage** (S3, Supabase Storage, Cloudflare R2) stores files like PDFs, images and audio. A **vector store** (pgvector, Pinecone, Qdrant) stores embeddings so you can search by meaning, which powers RAG.

**Analogy:** the relational database is a well-labelled filing cabinet with an index card for every customer. Object storage is the warehouse out back where you keep the big boxes, with the cabinet holding a note of which shelf each box is on. The vector store is a librarian who finds books by what they are about, not by their exact title.

### Why it matters for AI apps

- **Memory is not built into the model.** Chat history, user preferences and past outputs only persist if you store them.
- **RAG needs embeddings.** To let the AI answer from a client's PDFs, you chunk the text, create embeddings and store them for similarity search.
- **Usage tracking protects revenue.** Logging tokens per user per day in a table is how you enforce plan limits and bill fairly.

### Core concepts

| Concept | What it means |
| --- | --- |
| Table, row, column | A table holds one kind of thing; each row is one record; each column is one field |
| Primary key / foreign key | A unique id for each row / a column that points to a row in another table (messages.chat\_id to chats.id) |
| Schema | The defined structure: tables, columns, types and relationships |
| Index | A lookup structure that makes searching a column fast, at a small cost to writes |
| Migration | A versioned script that changes the schema safely, kept in Git |
| Embedding / vector | A list of numbers representing the meaning of text, used for similarity search |

### How it works

1. Design tables before coding: users, chats, messages, documents, usage.
2. Create them with migrations so every environment has the same schema.
3. Backend writes a row for each message (role, content, tokens, created\_at).
4. Uploaded files go to object storage; the database stores only the file path and metadata.
5. For RAG: split documents into chunks, embed each chunk, store vectors, and at query time fetch the closest chunks to send to the model.

### Tool picks

| Need | Free to start | Scale-up option |
| --- | --- | --- |
| Relational database | Supabase (Postgres), Neon | Supabase Pro, AWS RDS, Cloud SQL |
| File storage | Supabase Storage | Cloudflare R2 (no egress fees), AWS S3 |
| Vector search | pgvector inside Supabase | Pinecone, Qdrant, Weaviate |
| Key-value / cache | Upstash Redis free tier | Managed Redis (Layer 10) |
| Database GUI | Supabase Studio, TablePlus | DBeaver, pgAdmin |

### Mini build: a chat schema with vectors

```sql
-- Enable vector search
create extension if not exists vector;

create table chats (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  title text,
  created_at timestamptz default now()
);

create table messages (
  id bigserial primary key,
  chat_id uuid not null references chats(id) on delete cascade,
  role text check (role in ('user','assistant')),
  content text not null,
  tokens int default 0,
  created_at timestamptz default now()
);
create index on messages (chat_id, created_at);

create table doc_chunks (
  id bigserial primary key,
  user_id uuid not null,
  content text,
  embedding vector(1536)
);
```

### Common mistakes

| Do | Don't |
| --- | --- |
| Store files in object storage, paths in the database | Save PDFs or images as base64 in a text column |
| Use foreign keys so data stays connected | Copy the user's email into every table |
| Add indexes on columns you filter by (user\_id, chat\_id) | Wait until queries take 8 seconds to think about indexes |
| Change schema through migrations in Git | Click-edit production tables by hand |
| Record tokens used per request | Discover your usage only on the monthly invoice |
| Turn on automated backups (Layer 13) | Assume the provider will restore anything you delete |

### Layer 3 exam

1. Where should a user's uploaded 20 MB PDF be stored?
   - A) In a text column as base64
   - B) In localStorage
   - C) In object storage, with its path saved in the database
   - D) Inside the system prompt
2. What does a foreign key do?
   - A) Encrypts the table
   - B) Links a row to a row in another table
   - C) Translates data into another language
   - D) Speeds up the frontend
3. What is an embedding?
   - A) A list of numbers that represents the meaning of text
   - B) An iframe on a web page
   - C) A compressed image
   - D) A database password
4. Your query filtering messages by chat\_id is slow on 2 million rows. The first fix to try is...
   - A) Buy a bigger laptop
   - B) Delete old users
   - C) Switch to a NoSQL database
   - D) Add an index on chat\_id
5. Why use migrations?
   - A) To version schema changes so every environment matches
   - B) To move users between countries
   - C) To speed up AI responses
   - D) To replace backups
6. Which store powers "chat with your documents" search by meaning?
   - A) Object storage
   - B) A vector store such as pgvector
   - C) Browser cookies
   - D) A CDN
7. Why does an AI app need to store chat history itself?
   - A) The model remembers everything automatically
   - B) It is required by HTML
   - C) The model has no memory between requests unless you send context back
   - D) To make CSS work
8. What is the best way to know which users are driving your AI bill?
   - A) Guess from Twitter activity
   - B) Wait for the invoice
   - C) Ask users to self-report
   - D) Log tokens used per request per user in a usage table

**Scenario:** A client's AI legal assistant stores every uploaded contract as base64 text inside the messages table. The database is now 40 GB and slow, and the monthly bill has tripled. Propose a new storage design in three bullet points.

