# Layer 10: Caching & CDN

Caching stores the result of expensive work so the next request gets it instantly; a CDN caches files on servers close to your users. For AI apps, smart caching can cut response time from seconds to milliseconds and cut your LLM bill sharply.

### What it is

Caching happens at several levels. The **browser cache** keeps images and scripts on the user's device. A **CDN** (Content Delivery Network) copies static files to data centres worldwide, so a user in Madurai downloads from a nearby server, not from Virginia. A **server cache** (Redis) stores results of slow database queries or API calls. **AI-specific caches** include response caching (same question, same answer), semantic caching (similar question, reuse the answer) and **prompt caching** offered by providers, which discounts repeated long prefixes like big system prompts or documents.

**Analogy:** caching is the tea shop that keeps a flask of tea ready during rush hour instead of brewing a fresh cup for every customer. The CDN is opening small branches in every neighbourhood so nobody has to travel to the head office.

### Why it matters for AI apps

- **Repeated questions are common.** FAQs, onboarding questions and product queries often repeat; serving cached answers costs nothing.
- **Prompt caching saves real money.** If every call sends the same 5,000-token system prompt or document, provider prompt caching can cut the cost and latency of that part substantially.
- **Stale data is a risk.** A cached price, stock level or user profile that does not expire can show wrong information. Every cache needs an expiry and a reason.

### Core concepts

| Concept | What it means |
| --- | --- |
| Cache hit / miss | Hit: the answer was in the cache. Miss: compute it and store it |
| TTL (time to live) | How long a cached item stays valid before it expires |
| Cache invalidation | Removing or updating cached data when the source changes |
| CDN edge | A CDN server close to users that serves cached copies |
| Semantic cache | Reusing an answer when a new question is similar in meaning (by embedding distance) |
| Prompt caching | Provider feature that charges less for reusing the same long prompt prefix |

### How it works

1. Request arrives; build a cache key (for example, a hash of the normalised question plus the model and prompt version).
2. Look up the key in Redis. Hit: return the answer immediately.
3. Miss: call the model, return the answer, and store it with a TTL (for example 24 hours).
4. For static assets, the CDN serves files from the nearest edge with long cache headers.
5. When source data or the prompt version changes, invalidate the related keys so users never see stale answers.

### Tool picks

| Need | Free to start | Scale-up option |
| --- | --- | --- |
| CDN | Cloudflare free, Vercel Edge Network | Cloudflare Pro, AWS CloudFront |
| Server cache | Upstash Redis | Managed Redis (Redis Cloud, ElastiCache) |
| Next.js data caching | Built-in fetch cache and revalidate | ISR plus on-demand revalidation |
| Provider prompt caching | Anthropic and OpenAI prompt caching | Structured prompts designed for cache reuse |
| Semantic cache | pgvector similarity lookup | GPTCache, Redis vector search, LLM gateways |

### Mini build: cache AI answers in Redis

```javascript
import { Redis } from "@upstash/redis";
import crypto from "crypto";
const redis = Redis.fromEnv();
const PROMPT_VERSION = "faq-v3"; // bump to invalidate old answers

export async function answerFaq(question) {
  const normalised = question.trim().toLowerCase();
  const key = "faq:" + PROMPT_VERSION + ":" +
    crypto.createHash("sha256").update(normalised).digest("hex");

  const cached = await redis.get(key);
  if (cached) return { answer: cached, cached: true }; // hit

  const answer = await callModel(normalised);          // miss
  await redis.set(key, answer, { ex: 60 * 60 * 24 });   // TTL 24h
  return { answer, cached: false };
}
```

### Common mistakes

| Do | Don't |
| --- | --- |
| Set a TTL on every cache entry | Cache forever and serve outdated answers |
| Include prompt and model version in the cache key | Keep serving old answers after you change the prompt |
| Cache public, repeated answers | Cache personalised answers under a shared key (user A sees user B's data) |
| Put stable content first in prompts to benefit from prompt caching | Put timestamps or random ids at the start of every prompt |
| Serve static assets through a CDN | Serve images and videos from your API server |
| Track cache hit rate | Assume the cache works without measuring it |

### Layer 10 exam

1. What is a cache hit?
   - A) A server crash
   - B) The requested result was already stored and returned without recomputing
   - C) A failed login
   - D) A new deployment
2. What does TTL control?
   - A) How long a cached item stays valid
   - B) The number of users
   - C) The colour of the CDN
   - D) The model's temperature
3. A user in Coimbatore loads your app's images. What does a CDN do?
   - A) Encrypts the images
   - B) Deletes old images
   - C) Converts images to text
   - D) Serves them from an edge server close to the user
4. You updated your FAQ bot's system prompt, but users still get old answers. What is the likely cause?
   - A) The CDN is too fast
   - B) Redis is out of memory
   - C) The cache key does not include the prompt version, so old entries are reused
   - D) The model forgot the prompt
5. Why is caching personalised answers under a shared key dangerous?
   - A) It uses more tokens
   - B) One user could see another user's private answer
   - C) It slows the CDN
   - D) It is not dangerous
6. What is provider prompt caching best used for?
   - A) Caching images
   - B) Storing passwords
   - C) Replacing a database
   - D) Reducing cost and latency when the same long prompt prefix is reused
7. What is a semantic cache?
   - A) Reusing an answer when a new question is similar in meaning
   - B) A cache that only stores numbers
   - C) A browser setting
   - D) A type of DNS record
8. Which data should usually NOT be cached for long?
   - A) Your logo image
   - B) A public FAQ answer
   - C) Live stock levels or account balances
   - D) A CSS file

**Scenario:** Your e-commerce support bot answers "What is your return policy?" about 3,000 times a day, each time sending a 6,000-token policy document to the model. Propose a caching strategy using at least two cache layers, and explain how you would keep answers fresh when the policy changes.

