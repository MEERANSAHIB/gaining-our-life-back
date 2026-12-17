# Layer 6: Cloud & Compute

Compute is the processing power that runs your code and, sometimes, your AI models. Choose between serverless, containers, VMs and GPUs based on how long tasks run, how steady the traffic is, and what you can afford to leave running.

### What it is

Cloud providers (AWS, Google Cloud, Azure, plus simpler ones like Railway and DigitalOcean) rent you computers by the second, hour or month. You can rent them in four main shapes: **serverless functions** that wake up per request, **containers** that package your app and run anywhere, **virtual machines (VMs)** that behave like a full computer you manage, and **GPUs** for running or fine-tuning models yourself. Most AI startups do not need GPUs at all, because they call model APIs.

**Analogy:** serverless is booking an Ola or Uber per trip: pay per ride, nothing when idle. A container is a food truck: your kitchen packed into a box you can park anywhere. A VM is leasing a whole shop: always open, always paying rent. A GPU is renting a commercial oven: powerful and expensive, worth it only if you bake a lot.

### Why it matters for AI apps

- **API vs self-hosting is a compute decision.** Calling Claude or GPT needs only light compute. Running Llama or Qwen yourself needs GPUs and serious cost planning.
- **Background work needs its own compute.** Embedding 10,000 documents or running a long agent belongs in a worker or queue, not in a web request.
- **Idle resources burn money.** A forgotten GPU instance can cost more in a weekend than your API bill for the month.

### Core concepts

| Concept | What it means |
| --- | --- |
| Serverless | Code runs per request; scales to zero; pay per invocation and duration; has time limits and cold starts |
| Container (Docker) | Your app plus its dependencies in one portable image that runs the same everywhere |
| Virtual machine | A rented computer with full control; you patch and manage it |
| GPU instance | A machine with graphics processors for running or training models |
| Cold start | The delay when a serverless function wakes up after being idle |
| Region | The physical location of the data centre; closer to users means lower latency (Mumbai: ap-south-1) |

### How it works

1. Map your workloads: web requests (short), AI calls (seconds to a minute), background jobs (minutes), model hosting (always on).
2. Put short web and API requests on serverless or a small container.
3. Put long or heavy jobs on a worker container that pulls tasks from a queue.
4. Use model APIs by default; only rent GPUs when volume, privacy or cost math clearly justifies it.
5. Pick a region near your users (Mumbai for India) and set budget alerts on every cloud account.

### Tool picks

| Need | Free to start | Scale-up option |
| --- | --- | --- |
| Serverless functions | Vercel Functions, Cloudflare Workers | AWS Lambda, Google Cloud Run |
| Containers | Railway, Render | Google Cloud Run, AWS ECS/Fargate |
| VM / VPS | Hetzner, DigitalOcean droplet | AWS EC2, GCP Compute Engine |
| Job queues | Supabase pg\_cron, Upstash QStash | Inngest, Trigger.dev, AWS SQS |
| GPU for open models | Ollama on your own machine, Google Colab | Modal, RunPod, Together AI, AWS GPU instances |

### Mini build: offload a long AI job to a queue

```javascript
// API route: accept the job fast, process it in the background
import { Client } from "@upstash/qstash";
const qstash = new Client({ token: process.env.QSTASH_TOKEN });

export async function POST(req) {
  const { documentId } = await req.json();
  await qstash.publishJSON({
    url: `${process.env.APP_URL}/api/worker/embed`, // worker endpoint
    body: { documentId },
    retries: 3
  });
  return Response.json({ status: "queued" }, { status: 202 });
}
```

### Common mistakes

| Do | Don't |
| --- | --- |
| Start with model APIs and serverless | Rent a GPU on day one "to be safe" |
| Set budget alerts on AWS, GCP and every AI provider | Find out about a ₹60,000 bill at the end of the month |
| Move long jobs into queues and workers | Make users wait on a 2-minute HTTP request |
| Choose a region close to your users | Host in us-east-1 for an all-India user base without a reason |
| Shut down or schedule idle instances | Leave test VMs and GPUs running after a demo |
| Package apps in Docker for portability | Hand-configure a server nobody can recreate |

### Layer 6 exam

1. Your AI app calls the Claude API and serves 500 users. Do you need a GPU?
   - A) Yes, every AI app needs a GPU
   - B) Yes, for the frontend
   - C) No, the provider runs the model; you need only light compute
   - D) Only on weekends
2. What is a cold start?
   - A) The delay when an idle serverless function wakes up
   - B) A database backup
   - C) A failed deployment
   - D) A CSS animation
3. Where should embedding 10,000 documents run?
   - A) Inside the user's browser
   - B) In a single 10-second serverless request
   - C) In the system prompt
   - D) In a background worker pulling from a queue
4. What is the main benefit of a Docker container?
   - A) It makes code run without electricity
   - B) The app and its dependencies run the same in any environment
   - C) It replaces the database
   - D) It removes the need for auth
5. Your users are mostly in Chennai and Bengaluru. Which region makes most sense?
   - A) Mumbai (ap-south-1)
   - B) Oregon
   - C) São Paulo
   - D) It never matters
6. When does self-hosting an open-source model on GPUs make sense?
   - A) Always, it is free
   - B) Never
   - C) When volume, data privacy or cost math clearly justify it
   - D) When you have fewer than 10 users
7. What is the simplest protection against a surprise cloud bill?
   - A) Use a bigger instance
   - B) Turn off logging
   - C) Deploy less often
   - D) Budget alerts and spending limits on every account
8. Which workload suits serverless best?
   - A) A GPU training job running for 12 hours
   - B) Short, bursty API requests that can scale to zero
   - C) A database server
   - D) A permanently open WebSocket server with heavy state

**Scenario:** A client wants to "run our own Llama model on AWS for privacy" for an internal tool used by 15 employees, about 200 queries a day. Give them a cost-aware recommendation and one alternative that still respects privacy.

