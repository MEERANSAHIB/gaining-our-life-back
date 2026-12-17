# Layer 9: Rate Limiting

Rate limiting caps how many requests or tokens a user, IP or API key can use in a time window. For AI apps it is not optional: it is the difference between a predictable bill and waking up to a drained credit card.

### What it is

A rate limiter counts requests per identity (user id, IP address, API key) over a window and rejects extra requests with HTTP 429 Too Many Requests. Common algorithms are **fixed window** (100 per minute, counter resets on the minute), **sliding window** (smoother, counts the last 60 seconds) and **token bucket** (a bucket refills at a steady rate and allows short bursts). AI apps also need **quotas**: daily or monthly caps on messages, tokens or rupees spent per user.

**Analogy:** a rate limit is the metro turnstile that lets one person through every few seconds, so the platform never overflows. A quota is your monthly metro pass with a fixed number of rides. A token bucket is the turnstile letting a small group rush through after a quiet spell, then slowing back to its normal pace.

### Why it matters for AI apps

- **Each request costs real money.** A bot or a buggy loop can send thousands of LLM calls an hour.
- **Providers limit you too.** OpenAI and Anthropic enforce requests-per-minute and tokens-per-minute; your app must handle their 429s gracefully with retries and backoff.
- **Fair use keeps plans profitable.** A free tier with no cap invites abuse and makes your unit economics impossible.

### Core concepts

| Concept | What it means |
| --- | --- |
| Rate limit | Max requests per identity per time window, for example 20 per minute |
| Quota | Max usage per period, for example 50 messages or 100,000 tokens per day |
| HTTP 429 | The standard "Too Many Requests" response, ideally with a Retry-After header |
| Token bucket | Allows short bursts while enforcing an average rate |
| Exponential backoff | Waiting longer after each failed retry (1s, 2s, 4s...) when a provider rate-limits you |
| Spend cap | A hard monthly budget limit set in the AI provider's console |

### How it works

1. Identify the caller: user id if logged in, otherwise IP address.
2. Before the AI call, check the rate limiter (fast store like Redis) for this identity and window.
3. Over the limit: return 429 with Retry-After and a friendly message.
4. Within the limit: check the daily quota for the user's plan; if exceeded, return 429 with an upgrade prompt.
5. After the call, add the tokens used to the user's usage counter. Separately, set a monthly spend cap in the provider console as the last safety net.

### Tool picks

| Need | Free to start | Scale-up option |
| --- | --- | --- |
| Serverless rate limiting | Upstash Ratelimit (Redis) | Upstash Pro, self-managed Redis |
| Edge / IP limits | Cloudflare rate limiting rules | Cloudflare WAF advanced rules |
| Python APIs | slowapi for FastAPI | Redis-backed limiter + API gateway |
| API gateway | Supabase Edge Functions with Upstash | Kong, AWS API Gateway usage plans |
| LLM spend control | Provider usage limits and alerts | LLM gateways like Portkey, LiteLLM, Helicone with budgets |

### Mini build: per-user limits with Upstash

```javascript
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

const limiter = new Ratelimit({
  redis: Redis.fromEnv(),
  limiter: Ratelimit.slidingWindow(10, "60 s") // 10 requests per minute
});

export async function POST(req) {
  const user = await getUser(req); // from Layer 4
  const id = user?.id ?? req.headers.get("x-forwarded-for") ?? "anon";
  const { success, reset } = await limiter.limit(id);
  if (!success) {
    const wait = Math.ceil((reset - Date.now()) / 1000);
    return new Response("Slow down a little and try again.", {
      status: 429,
      headers: { "Retry-After": String(wait) }
    });
  }
  // ...check daily quota, then call the model
}
```

### Common mistakes

| Do | Don't |
| --- | --- |
| Limit per user and per IP | Rely only on the provider's limits to protect you |
| Set a monthly spend cap in every AI console | Leave your provider account on unlimited billing |
| Return 429 with Retry-After and a clear message | Silently drop requests or return 500 |
| Retry provider 429s with exponential backoff | Retry instantly in a tight loop and make it worse |
| Combine short rate limits with daily quotas | Allow unlimited free-tier usage "for growth" |
| Count tokens, not just requests | Treat a 20-word prompt and a 20-page prompt as equal |

### Layer 9 exam

1. Which HTTP status code means Too Many Requests?
   - A) 401
   - B) 403
   - C) 500
   - D) 429
2. What is the difference between a rate limit and a quota?
   - A) They are identical
   - B) Rate limit caps requests per short window; quota caps total usage per day or month
   - C) Quota is only for admins
   - D) Rate limits apply only to databases
3. Your app gets a 429 from the AI provider. What is the best response?
   - A) Retry with exponential backoff and show the user a gentle wait message
   - B) Retry 100 times instantly
   - C) Crash the server
   - D) Switch off the feature permanently
4. Which algorithm allows short bursts while keeping a steady average rate?
   - A) Round robin
   - B) Fixed DNS
   - C) Token bucket
   - D) Bubble sort
5. How should you identify a caller who is not logged in?
   - A) By their name
   - B) You cannot rate limit them
   - C) By their browser theme
   - D) By IP address
6. Why count tokens and not only requests?
   - A) Tokens are free
   - B) One huge prompt can cost as much as hundreds of small ones
   - C) Requests cannot be counted
   - D) Providers bill per request only
7. What is the final safety net if every limit in your code fails?
   - A) A bigger database
   - B) More logging
   - C) A hard monthly spend cap in the AI provider console
   - D) A CDN
8. Where should the rate limit counter be stored for a serverless app?
   - A) A fast shared store like Redis
   - B) In a global variable inside the function
   - C) In the user's cookie
   - D) In the system prompt

**Scenario:** Your free AI caption generator went viral on Instagram. Overnight, one IP sent 18,000 requests and your Anthropic bill hit ₹27,000. Design the rate limiting and quota setup you would deploy today, with exact numbers for free and paid users.

