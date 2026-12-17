# Video Plan: Secret Guide to Build Production-Ready AI Apps

## Title options
- Secret Guide to Build Production-Ready AI Apps (13 Layers)
- Your AI App Works on Your Laptop. Here's Why It'll Break in Production.
- Vibe-coded an AI app? These 13 layers decide if it survives real users

## Hook (first 30 seconds)
"You built an AI app in Lovable or Cursor in one afternoon. It works. But a demo is only 3 layers. A real product needs 13. Miss the wrong one and you get a leaked API key, a ₹40,000 bill overnight, or a database anyone can read. Here are all 13 in 15 minutes."

## Structure (about 15 to 18 minutes)

| Time | Section | What you show |
|------|---------|---------------|
| 0:00 | Hook + the demo vs product gap | 13-layer stack visual, layers 1-3 lit, 4-13 dark |
| 1:00 | Group 1: Build it (L1-L4) | Frontend, API, Database, Auth. Moment: an API key leaking through DevTools |
| 5:00 | Group 2: Ship it (L5-L7) | Hosting, Compute, CI/CD. Moment: preview vs production, one-click rollback |
| 8:00 | Group 3: Protect it (L8-L10) | Security/RLS, Rate limiting, Caching. Moment: the ₹27,000 overnight bill |
| 12:00 | Group 4: Survive it (L11-L13) | Scaling, Logs, Recovery. Moment: "backups you've never restored don't exist" |
| 15:00 | The checklist | Score your app on all 13: Missing / Weak / Solid |
| 16:00 | Bonus: the 13-agent kit | `/audit-13` running 13 agents in parallel on a real app |
| 17:00 | CTA | Free guide + kit link, community, Done-For-You audit |

## Per-layer beat (about 60 seconds each)
1. One-line definition
2. Real-life analogy (from the layer file)
3. The AI-specific risk
4. One fix

## One-liners per layer
| # | Layer | One question it answers |
|---|-------|-------------------------|
| 1 | Frontend | What does the user see and touch? |
| 2 | APIs & Backend | Where does the real work and the secret stuff happen? |
| 3 | Database & Storage | Where does data live, and in what shape? |
| 4 | Auth & Permissions | Who are you, and what are you allowed to do? |
| 5 | Hosting & Deployment | How does my laptop code become a live URL? |
| 6 | Cloud & Compute | What machines run my code, and how do I pay? |
| 7 | CI/CD & Version Control | How do I ship changes safely, many times a day? |
| 8 | Security & RLS | How do I stop people seeing what isn't theirs? |
| 9 | Rate Limiting | How do I stop one user or bot burning my budget? |
| 10 | Caching & CDN | How do I make it fast and cheap by not repeating work? |
| 11 | Load Balancing & Scaling | What happens when 10x users show up at once? |
| 12 | Error Tracking & Logs | How do I know it broke before users tell me? |
| 13 | Availability & Recovery | How do I come back when something big fails? |
