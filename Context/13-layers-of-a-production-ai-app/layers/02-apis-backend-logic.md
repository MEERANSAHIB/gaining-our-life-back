# Layer 2: APIs & Backend Logic

The backend is the trusted part of your app: it holds secrets, checks who is asking, talks to the AI model and the database, and decides what is allowed. The API is the menu of requests your frontend (or anyone else) can make to it.

### What it is

An API (Application Programming Interface) is a set of URLs, called endpoints, that accept requests and return responses, usually as JSON. A REST API uses HTTP methods to describe intent: GET reads, POST creates, PUT or PATCH updates, DELETE removes. Each response carries a status code that says what happened.

**Analogy:** the API is the waiter and the backend is the kitchen. You never walk into the kitchen; you give the waiter an order from the menu, the kitchen cooks it with ingredients you never see (API keys, database), and the waiter brings back your plate or tells you "sorry, that is not available".

### Why it matters for AI apps

- **The backend is the only safe place to call the LLM.** It adds your API key, your system prompt and your guardrails on the server.
- **Prompt logic is business logic.** System prompts, tool definitions and RAG retrieval belong on the server, where users cannot read or edit them.
- **Validate before you spend.** Checking input length and format before calling the model stops a 50,000-word paste from costing you real money.

### Core concepts

| Concept | What it means |
| --- | --- |
| Endpoint | A specific URL plus method, for example POST /api/chat |
| HTTP methods | GET read, POST create, PUT/PATCH update, DELETE remove |
| Status codes | 2xx success, 4xx client mistake (400 bad input, 401 not logged in, 403 not allowed, 429 too many requests), 5xx server failure |
| JSON payload | The structured data sent in a request body or returned in a response |
| Serverless function | A backend endpoint that runs on demand, no server to manage (Vercel Functions, Supabase Edge Functions) |
| Webhook | A URL another service calls when something happens, for example Razorpay calling you after a payment |

### How it works

1. Frontend sends POST /api/chat with JSON { prompt } and the user's session token.
2. Backend verifies the session (Layer 4) and returns 401 if missing.
3. Backend validates input: required fields, max length, allowed values; returns 400 if bad.
4. Backend builds the full request: system prompt + user prompt + context, adds the API key from server environment variables, and calls the model.
5. Backend saves the conversation to the database, then streams or returns the reply with status 200.

### Tool picks

| Need | Free to start | Scale-up option |
| --- | --- | --- |
| JavaScript backend | Next.js API routes on Vercel | Node.js with Express or Hono on a container |
| Python backend | FastAPI | FastAPI on Railway, Render or Cloud Run |
| Serverless functions | Supabase Edge Functions | AWS Lambda, Cloudflare Workers |
| Testing APIs | Postman, Bruno, curl | Postman collections in CI |
| No-code backend | n8n webhook workflows | Self-hosted n8n with queue mode |

### Mini build: a FastAPI chat endpoint

```python
# backend/main.py
import os
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field
from anthropic import Anthropic

app = FastAPI()
client = Anthropic(api_key=os.environ["ANTHROPIC_API_KEY"])  # server-only secret

class ChatIn(BaseModel):
    prompt: str = Field(min_length=1, max_length=4000)  # validate before spending

@app.post("/api/chat")
def chat(body: ChatIn):
    try:
        msg = client.messages.create(
            model="claude-sonnet-5-5",
            max_tokens=800,
            system="You are a helpful resume coach.",
            messages=[{"role": "user", "content": body.prompt}],
        )
        return {"reply": msg.content[0].text}
    except Exception:
        raise HTTPException(status_code=502, detail="AI service unavailable")
```

### Common mistakes

| Do | Don't |
| --- | --- |
| Return correct status codes (400, 401, 403, 429) | Return 200 with { error: ... } for everything |
| Validate and cap input size on the server | Send whatever the user typed straight to the model |
| Set max\_tokens on every model call | Let the model write unlimited output on your bill |
| Keep system prompts on the server | Send the system prompt from the frontend where users can change it |
| Return a generic error message to users | Leak stack traces or internal details in responses |
| Verify webhook signatures | Trust any request that hits your webhook URL |

### Layer 2 exam

1. Which HTTP method is normally used to create a new chat message?
   - A) GET
   - B) POST
   - C) DELETE
   - D) HEAD
2. A request arrives with no session token for a protected endpoint. Which status code fits best?
   - A) 200
   - B) 404
   - C) 401
   - D) 500
3. A logged-in user tries to delete another user's project. Which status code fits best?
   - A) 403
   - B) 201
   - C) 302
   - D) 429
4. Where should the system prompt for your AI agent be defined?
   - A) In the frontend, so users can customise it freely
   - B) In the URL query string
   - C) In localStorage
   - D) On the server, inside the backend logic
5. What is the main reason to validate input length before calling the LLM?
   - A) To protect your token bill and model limits
   - B) To make CSS load faster
   - C) Because JSON cannot hold long text
   - D) It is not needed
6. What is a webhook?
   - A) A frontend animation
   - B) A type of database index
   - C) A URL another service calls to notify you of an event
   - D) A CSS framework
7. A serverless function is best described as...
   - A) A server that never turns off
   - B) Code that runs on demand without you managing the server
   - C) A frontend component
   - D) A function with no inputs
8. Which response is safest when the AI provider times out?
   - A) Return the full stack trace to the user
   - B) Return 200 with an empty reply
   - C) Retry forever until it works
   - D) Return a clear 502 or 503 with a friendly message and log the details

**Scenario:** Your n8n workflow receives Razorpay payment webhooks and upgrades the user to Pro. A friend shows you he can upgrade himself by sending a fake POST to the same URL. What two checks should the workflow add before upgrading anyone?

