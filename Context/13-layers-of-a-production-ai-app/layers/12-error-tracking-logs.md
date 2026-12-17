# Layer 12: Error Tracking & Logs

Observability means you can see what your app is doing and know it broke before your users tell you. For AI apps that includes classic errors and logs plus LLM traces: every prompt, response, token count, latency and cost.

### What it is

**Error tracking** (Sentry) captures crashes and exceptions with the stack trace, user and browser, and alerts you. **Logs** are timestamped records of events ("user 42 started chat", "model call took 6.2s"). **Metrics** are numbers over time: requests per minute, error rate, p95 latency. **Uptime monitoring** pings your site every minute from outside. **LLM observability** (Langfuse, Helicone, LangSmith) records each model call as a trace, so you can see exactly what the agent did, step by step.

**Analogy:** error tracking is the smoke alarm, logs are the CCTV recording, metrics are the car dashboard, and LLM tracing is the flight data recorder that shows every decision the pilot (your agent) made before landing.

### Why it matters for AI apps

- **AI fails quietly.** A bad answer, a hallucination or an agent stuck in a loop returns HTTP 200; only traces and evaluations reveal it.
- **Cost is a metric.** Tracking tokens and rupees per user, feature and model shows where money goes and which prompt change made it spike.
- **Debugging needs the exact prompt.** Without logging the full input, context and output, you cannot reproduce what went wrong.

### Core concepts

| Concept | What it means |
| --- | --- |
| Exception / stack trace | An error and the chain of function calls that led to it |
| Structured logging | Logs written as JSON fields (user\_id, route, latency\_ms) so they can be searched and filtered |
| Log levels | debug, info, warn, error: how serious an event is |
| p95 latency | 95% of requests are faster than this number; better than averages for spotting slow users |
| Alerting | Notifications (email, Slack, WhatsApp) when error rate, latency or cost crosses a threshold |
| LLM trace | A record of a model or agent run: prompts, tool calls, outputs, tokens, cost, time |

### How it works

1. Install error tracking in frontend and backend; errors arrive with stack trace, release version and user id.
2. Write structured logs for key events, with a request id to link everything from one request.
3. Wrap model calls with an LLM observability tool to capture prompt, response, tokens, latency and cost.
4. Set up uptime checks and alerts for error rate, latency, and daily AI spend.
5. Review dashboards weekly; turn real failing conversations into eval test cases (Layer 7).

### Tool picks

| Need | Free to start | Scale-up option |
| --- | --- | --- |
| Error tracking | Sentry free tier | Sentry Team, Datadog |
| Logs | Vercel / Railway built-in logs, Better Stack free | Better Stack, Axiom, Grafana Loki |
| Uptime monitoring | UptimeRobot, Better Stack free | Better Stack status pages, Checkly |
| LLM observability | Langfuse (open source), Helicone free | Langfuse Cloud, LangSmith, Braintrust |
| Metrics dashboards | Supabase reports, Vercel Analytics | Grafana, Datadog |

### Mini build: Sentry plus a traced model call

```python
import os, time, logging, json
import sentry_sdk
from langfuse import observe

sentry_sdk.init(dsn=os.environ["SENTRY_DSN"], traces_sample_rate=0.2)
log = logging.getLogger("app")

@observe()  # Langfuse records prompt, output, tokens and latency
def ask_model(user_id: str, prompt: str) -> str:
    start = time.time()
    reply = call_claude(prompt)
    log.info(json.dumps({
        "event": "model_call",
        "user_id": user_id,
        "latency_ms": int((time.time() - start) * 1000),
        "prompt_chars": len(prompt)
    }))
    return reply
```

### Common mistakes

| Do | Don't |
| --- | --- |
| Track errors in frontend and backend | Rely on users to report bugs on WhatsApp |
| Use structured JSON logs with a request id | Scatter print("here 2") statements across the code |
| Trace every LLM call with tokens and cost | Guess which feature is driving the AI bill |
| Redact passwords, keys and sensitive personal data from logs | Log full credit card numbers, Aadhaar numbers or API keys |
| Alert on error rate, latency and daily spend | Alert on every single warning until everyone mutes the channel |
| Turn bad AI conversations into eval cases | Fix the prompt once and never test it again |

### Layer 12 exam

1. Your agent returns a confidently wrong answer with HTTP 200. Which tool helps you see what it did?
   - A) An LLM trace showing prompts, tool calls and outputs
   - B) The CDN cache
   - C) A DNS record
   - D) The CSS file
2. What is structured logging?
   - A) Logging only errors
   - B) Writing logs on paper
   - C) Deleting old logs daily
   - D) Writing logs as fields (JSON) that can be searched and filtered
3. What does p95 latency of 4 seconds mean?
   - A) Average latency is 4 seconds
   - B) 5% of requests fail
   - C) 95% of requests are faster than 4 seconds
   - D) The server restarts every 4 seconds
4. Which should never appear in your logs?
   - A) Request id
   - B) API keys and sensitive personal identifiers
   - C) Route name
   - D) Latency in milliseconds
5. What does uptime monitoring do?
   - A) Checks your site from outside at regular intervals and alerts when it is down
   - B) Speeds up the site
   - C) Writes code
   - D) Backs up the database
6. Why track AI cost per feature and per user?
   - A) It is required by Git
   - B) To make the frontend faster
   - C) To see where money goes and catch spikes from a prompt change or abuse
   - D) It is not useful
7. What is the purpose of a request id in logs?
   - A) To bill the user
   - B) To link all log lines and traces from one request
   - C) To encrypt logs
   - D) To speed up the database
8. Your team gets 300 alert notifications a day and now ignores them. What is the fix?
   - A) Delete the alerting tool
   - B) Add more alerts
   - C) Move alerts to email only
   - D) Alert only on meaningful thresholds and group noisy warnings

**Scenario:** A client says "the chatbot sometimes gives wrong refund amounts, but we cannot reproduce it". They have no logging beyond the hosting dashboard. Describe the observability setup you would add this week and how you would use it to find and fix the issue.

