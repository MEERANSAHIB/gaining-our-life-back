# Layer 5: Hosting & Deployment

Hosting is where your app lives on the internet; deployment is the act of moving a new version there. A good setup gives you a live URL, HTTPS, separate preview and production environments, and a one-click rollback.

### What it is

Your code has to run on a computer that is always on and reachable by a public address. Hosting platforms handle that for you. Static frontends can sit on a CDN. Full-stack apps with API routes run on platforms like Vercel or Netlify. Long-running Python or Node servers, workers and n8n run on container hosts like Railway, Render or a VPS. A domain name (yourapp.in) points to that host through DNS, and an SSL certificate gives you HTTPS.

**Analogy:** your code is a shop you designed at home. Hosting is renting a space in a busy market street. Deployment is moving the new shelves and stock into that space overnight, without closing the shop for customers.

### Why it matters for AI apps

- **Timeouts kill AI features.** Many serverless plans cut requests at 10 to 60 seconds. Long agent runs or big document processing need longer limits, streaming, or a background worker.
- **Secrets live in the host.** API keys are set as environment variables in the hosting dashboard, separately for preview and production.
- **Previews let you test prompts safely.** Every pull request can get its own preview URL to test a new system prompt before real users see it.

### Core concepts

| Concept | What it means |
| --- | --- |
| Environment | A separate copy of the app: development (laptop), preview or staging, production (real users) |
| Environment variables | Config and secrets set per environment, never committed to Git |
| Build | Turning source code into optimised files ready to run |
| DNS | The internet's phone book, mapping yourapp.in to your host's address |
| SSL / HTTPS | Encryption between user and server; free and automatic on modern hosts |
| Rollback | Instantly switching back to the last working version |

### How it works

1. Connect your GitHub repo to the host (Vercel, Railway).
2. Set environment variables for preview and production separately.
3. Push to a branch: the host builds the app and gives a preview URL.
4. Merge to main: the host builds and promotes it to production.
5. Point your domain's DNS to the host; HTTPS is issued automatically. If the new version breaks, roll back with one click.

### Tool picks

| Need | Free to start | Scale-up option |
| --- | --- | --- |
| Next.js / React apps | Vercel Hobby, Netlify | Vercel Pro (longer function limits, team) |
| Python / FastAPI / workers | Render free tier, Railway trial | Railway, Render paid, Fly.io |
| Self-hosted n8n, Docker apps | A small VPS (Hetzner, DigitalOcean) with Coolify | Managed containers (Cloud Run, AWS ECS) |
| Static sites | Cloudflare Pages, GitHub Pages | Cloudflare Pages with Workers |
| Domains and DNS | Cloudflare DNS (free) | Cloudflare with proxy and WAF |

### Mini build: a minimal Dockerfile for a FastAPI backend

```dockerfile
# Dockerfile: runs the same on Railway, Render, Cloud Run or a VPS
FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
# Secrets come from the host's environment variables, not from this file
ENV PORT=8000
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port $PORT"]
```

### Common mistakes

| Do | Don't |
| --- | --- |
| Keep separate preview and production environments | Test new prompts directly on production |
| Use different API keys and databases per environment | Point the preview app at the production database |
| Add .env to .gitignore | Commit .env files to GitHub |
| Use streaming or background jobs for long AI tasks | Run a 3-minute agent inside a 10-second serverless function |
| Know where the rollback button is before you need it | Debug a broken production deploy live while users wait |
| Use a custom domain with HTTPS | Share a random .vercel.app URL with paying clients |

### Layer 5 exam

1. What is the purpose of a preview or staging environment?
   - A) To store backups
   - B) To host the database
   - C) To replace production
   - D) To test changes on a real URL before real users see them
2. Where should production API keys be set?
   - A) As environment variables in the hosting platform
   - B) In a committed .env file
   - C) In the README
   - D) In the frontend bundle
3. Your AI document summariser fails on large PDFs with a timeout after 10 seconds. What is the best fix?
   - A) Ask users to upload smaller files forever
   - B) Remove error messages
   - C) Move processing to a background job or a host with longer limits, and stream or poll for results
   - D) Deploy more often
4. What does DNS do?
   - A) Encrypts traffic
   - B) Maps your domain name to your host's address
   - C) Stores your code
   - D) Runs your tests
5. A new deploy breaks login for everyone. What should you do first?
   - A) Delete the database
   - B) Post on social media
   - C) Start rewriting the auth code
   - D) Roll back to the last working deployment, then debug
6. Which host type suits a self-hosted n8n instance best?
   - A) A container host or VPS that runs continuously
   - B) A static site host
   - C) A browser extension
   - D) A CDN cache
7. Why should preview deployments use a separate database?
   - A) Preview databases are faster
   - B) So tests cannot corrupt or leak real user data
   - C) It is required by DNS
   - D) It makes HTTPS work
8. What gives your site HTTPS on platforms like Vercel or Cloudflare?
   - A) Writing https in the code
   - B) A bigger server
   - C) An SSL/TLS certificate issued automatically by the platform
   - D) Turning off JavaScript

**Scenario:** A freelancer deploys every change straight to production from his laptop using one shared .env file, and the preview app uses the same Supabase project. Design a safer three-environment setup and say what changes for keys and databases.

