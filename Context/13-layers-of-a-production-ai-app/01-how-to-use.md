# How to use this guide

A demo that works on your laptop and an AI app that survives real users are separated by 13 layers. This guide walks you through each one, in the order a request actually travels, so you know what to build, what to buy, and what breaks first.

Vibe-coding tools like Lovable, Bolt, Cursor and Claude Code get you to layer 1 to 3 in an afternoon. Layers 4 to 13 are where most AI products quietly fail: leaked API keys, a surprise ₹40,000 OpenAI bill, a database anyone can read, an outage nobody notices for six hours. Learn these layers once and you can review any AI build, yours or a client's, with confidence.

### The 13 layers at a glance

| # | Layer | The one question it answers |
| --- | --- | --- |
| 1 | Frontend Foundations | What does the user see and touch? |
| 2 | APIs & Backend Logic | Where does the real work and the secret stuff happen? |
| 3 | Database & Storage | Where does data live, and in what shape? |
| 4 | Auth & Permissions | Who are you, and what are you allowed to do? |
| 5 | Hosting & Deployment | How does code on my laptop become a live URL? |
| 6 | Cloud & Compute | What machines run my code, and how do I pay for them? |
| 7 | CI/CD & Version Control | How do I ship changes safely, many times a day? |
| 8 | Security & RLS | How do I stop people seeing or breaking what is not theirs? |
| 9 | Rate Limiting | How do I stop one user, bot or bug from burning my budget? |
| 10 | Caching & CDN | How do I make it fast and cheap by not repeating work? |
| 11 | Load Balancing & Scaling | What happens when 10x users show up at once? |
| 12 | Error Tracking & Logs | How do I know something broke before users tell me? |
| 13 | Availability & Recovery | How do I come back when something big fails? |

### How each chapter works

Every layer follows the same eight parts, so you always know where to look:

1. **What it is**: the idea in plain words, with a real-life analogy.
2. **Why it matters for AI apps**: the specific risk or cost for LLM-powered products.
3. **Core concepts**: the 5 to 6 terms you must be able to explain.
4. **How it works**: the flow, step by step.
5. **Tool picks**: a free-to-start option and a scale-up option.
6. **Mini build**: a small snippet you can run or adapt.
7. **Common mistakes**: what to do and what to avoid.
8. **Layer exam**: 8 multiple-choice questions and 1 scenario question.

### How to study

- Read one layer per day. Thirteen days, done.
- Do the exam without looking back. Score 7 out of 8 or better before moving on.
- Check the Answer Key at the end of this doc. Every answer has a one-line reason.
- Answer the scenario question out loud or in writing, as if explaining to a client. That is the real test.
- Open one of your own projects and ask: which of these 13 layers is missing or weak?

