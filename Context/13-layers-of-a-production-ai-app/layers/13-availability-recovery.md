# Layer 13: Availability & Recovery

Availability is how much of the time your app works; recovery is how fast you come back, and how much data you lose, when something big fails. Every serious app needs tested backups, a written recovery plan, and graceful behaviour when a dependency such as the AI provider goes down.

### What it is

Availability is measured as a percentage of uptime: 99.9% ("three nines") allows about 43 minutes of downtime a month; 99.99% allows about 4 minutes. Recovery is defined by two numbers: **RPO** (Recovery Point Objective), how much data you can afford to lose, and **RTO** (Recovery Time Objective), how long you can afford to be down. Tools include automated **backups**, **point-in-time recovery**, **redundancy** across zones or regions, and **graceful degradation** so the app stays partly useful when a dependency fails.

**Analogy:** availability is a hospital's promise to stay open. Backups are the patient records copied to another building every night. RPO is "we can lose at most one day of records"; RTO is "we can run on the backup generator within ten minutes". Graceful degradation is still treating patients by torchlight when the main power fails.

### Why it matters for AI apps

- **You depend on providers you do not control.** AI APIs, auth providers and hosts all have incidents; your app should fail softly, not show a blank screen.
- **Your data is your moat.** Conversations, embeddings, fine-tuning sets and customer documents are hard or impossible to recreate without backups.
- **Clients ask about SLAs.** B2B customers and agency clients expect a clear uptime target and a recovery plan in writing.

### Core concepts

| Concept | What it means |
| --- | --- |
| Uptime / SLA | Percentage of time the service works / the promise you make to customers about it |
| RPO | Maximum acceptable data loss, measured in time (for example 1 hour) |
| RTO | Maximum acceptable downtime before service is restored (for example 30 minutes) |
| Point-in-time recovery | Restoring a database to any exact moment, for example 2 minutes before a bad delete |
| Redundancy | Running copies across zones, regions or providers so one failure does not stop everything |
| Graceful degradation | Keeping core features working, with a clear message, when a dependency fails |

### How it works

1. Set targets with the business: for example 99.9% uptime, RPO 1 hour, RTO 1 hour.
2. Enable automated daily backups and point-in-time recovery; keep an extra copy outside the main provider.
3. Test a restore into a separate project every quarter and time it against your RTO.
4. Design fallbacks: backup AI model, cached answers, a read-only mode, and a friendly "AI is busy, try again" message.
5. Write a one-page incident runbook: who is on call, how to roll back, how to restore, and how to update users on a status page.

### Tool picks

| Need | Free to start | Scale-up option |
| --- | --- | --- |
| Database backups | Supabase daily backups (paid plans), pg\_dump via GitHub Actions to R2 | Supabase point-in-time recovery, AWS RDS snapshots |
| File backups | Scheduled copy of storage buckets to Cloudflare R2 | Cross-region bucket replication |
| Status page | Better Stack or UptimeRobot status pages | Atlassian Statuspage, Instatus |
| AI provider redundancy | Fallback model via LiteLLM or OpenRouter | Multi-provider gateway with health-based routing |
| Incident management | A shared runbook doc + WhatsApp or Slack alerts | PagerDuty, incident.io |

### Mini build: nightly off-site database backup

```yaml
# .github/workflows/backup.yml
name: Nightly DB backup
on:
  schedule:
    - cron: "30 20 * * *"   # 2:00 AM IST
jobs:
  backup:
    runs-on: ubuntu-latest
    steps:
      - name: Install Postgres client
        run: sudo apt-get install -y postgresql-client
      - name: Dump database
        run: pg_dump "$DATABASE_URL" -Fc -f backup_$(date +%F).dump
        env:
          DATABASE_URL: ${{ secrets.DATABASE_URL }}
      - name: Upload to Cloudflare R2
        run: aws s3 cp backup_$(date +%F).dump s3://db-backups/ --endpoint-url "$R2_ENDPOINT"
        env:
          AWS_ACCESS_KEY_ID: ${{ secrets.R2_ACCESS_KEY_ID }}
          AWS_SECRET_ACCESS_KEY: ${{ secrets.R2_SECRET_ACCESS_KEY }}
          R2_ENDPOINT: ${{ secrets.R2_ENDPOINT }}
```

### Common mistakes

| Do | Don't |
| --- | --- |
| Test restores regularly | Assume backups work because the toggle is on |
| Keep one backup copy outside your main provider | Store backups in the same account that could be deleted or locked |
| Agree RPO and RTO with the client in writing | Promise "100% uptime" in a proposal |
| Show a friendly fallback when the AI provider is down | Show a raw error or a spinner that never stops |
| Keep a short incident runbook | Figure out the restore steps for the first time during an outage |
| Communicate on a status page during incidents | Go silent while customers flood your DMs |

### Layer 13 exam

1. Roughly how much downtime per month does 99.9% uptime allow?
   - A) 4 minutes
   - B) About 43 minutes
   - C) 7 hours
   - D) 3 days
2. What does RPO measure?
   - A) How fast the frontend loads
   - B) The number of users online
   - C) How much data, in time, you can afford to lose
   - D) The cost of the server
3. What does RTO measure?
   - A) How long you can be down before service is restored
   - B) The size of a backup file
   - C) The number of retries
   - D) Token usage
4. Backups have been enabled for a year but never restored. What is the risk?
   - A) None, the toggle is on
   - B) Backups use too many tokens
   - C) The CDN will break
   - D) You do not know if they work or how long a restore takes
5. Someone runs a bad DELETE on the users table at 3:42 PM. Which feature recovers the data most precisely?
   - A) A CDN purge
   - B) Point-in-time recovery to 3:41 PM
   - C) Restarting the server
   - D) Clearing Redis
6. The AI provider has a 40-minute outage. What is the best user experience?
   - A) A fallback model or cached answers, plus a clear message
   - B) A blank white screen
   - C) A raw stack trace
   - D) Logging users out
7. Why keep a backup copy outside your main cloud provider?
   - A) It is faster to restore
   - B) It is required by HTML
   - C) So an account lockout, deletion or provider failure does not take your backups with it
   - D) To save tokens
8. What should an incident runbook contain?
   - A) Marketing copy
   - B) The full source code
   - C) Only the CEO's phone number
   - D) Who responds, how to roll back or restore, and how to update users

**Scenario:** A client running an AI customer-support SaaS asks you to "make it reliable" before signing a contract that promises 99.9% uptime. Write the recovery plan you would propose: targets (uptime, RPO, RTO), backups, AI provider fallback and incident communication.

