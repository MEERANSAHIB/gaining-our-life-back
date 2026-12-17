# Layer 7: CI/CD & Version Control

Version control (Git) records every change so you can review, undo and collaborate; CI/CD automatically tests and ships each change. Together they let you deploy many times a day without fear, which matters even more when AI tools write half your code.

### What it is

**Git** saves snapshots of your code called commits. **Branches** let you work on a feature without touching the main code. **Pull requests (PRs)** on GitHub let you or a reviewer check changes before merging. **Continuous Integration (CI)** runs checks (lint, tests, build) on every push. **Continuous Delivery/Deployment (CD)** ships the merged code to preview or production automatically.

**Analogy:** Git is a time machine with a save point after every meaningful change. CI is the quality inspector at the factory line who rejects any part that fails a test. CD is the conveyor belt that carries only approved parts to the showroom.

### Why it matters for AI apps

- **AI coding tools change many files at once.** Small commits and PRs let you see exactly what Cursor or Claude Code changed and roll back a bad suggestion in seconds.
- **Prompts are code.** Keep system prompts and tool definitions in the repo so changes are reviewed, versioned and reversible.
- **Evals belong in CI.** A small set of test prompts with expected behaviour can catch a prompt change that breaks your agent before it ships.

### Core concepts

| Concept | What it means |
| --- | --- |
| Commit | A saved snapshot with a message describing the change |
| Branch | A separate line of work, merged back into main when ready |
| Pull request | A proposal to merge a branch, with a diff, review and checks |
| CI pipeline | Automated checks run on every push: install, lint, test, build |
| CD | Automatic deployment of passing code to preview or production |
| Secrets scanning | Tools that block commits containing API keys or passwords |

### How it works

1. Create a branch: git checkout -b feature/usage-limits.
2. Make small commits with clear messages as you build.
3. Push and open a pull request; CI runs lint, tests, build and prompt evals.
4. Review the diff (yours, a teammate's, or an AI reviewer's); fix anything red.
5. Merge to main; CD deploys to production. If something breaks, revert the commit or roll back the deploy.

### Tool picks

| Need | Free to start | Scale-up option |
| --- | --- | --- |
| Code hosting | GitHub free | GitHub Team with branch protection |
| CI pipelines | GitHub Actions | GitHub Actions with larger runners, CircleCI |
| Deploy on merge | Vercel / Railway Git integration | Argo CD, Cloud Build for containers |
| Secret scanning | GitHub push protection, gitleaks | GitGuardian |
| AI code review | Claude Code or Copilot review on PRs | CodeRabbit, Greptile |
| Prompt evals | promptfoo in CI | Braintrust, LangSmith, custom eval suites |

### Mini build: a GitHub Actions pipeline

```yaml
# .github/workflows/ci.yml
name: CI
on:
  pull_request:
  push:
    branches: [main]
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npm ci
      - run: npm run lint
      - run: npm test
      - run: npm run build
      - name: Prompt evals
        run: npx promptfoo eval --config evals/promptfooconfig.yaml
        env:
          ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
```

### Common mistakes

| Do | Don't |
| --- | --- |
| Commit small and often with clear messages | Make one giant "final changes" commit a week |
| Protect main: require PR and passing checks | Push straight to main on a live product |
| Store secrets in GitHub Secrets | Paste API keys into workflow files |
| Review every AI-generated diff before merging | Accept 40 changed files from an AI agent without reading |
| Version prompts in the repo | Edit the live system prompt in a dashboard with no history |
| Run a few prompt evals in CI | Discover a broken agent from an angry customer |

### Layer 7 exam

1. What does a Git commit represent?
   - A) A deployed server
   - B) A saved snapshot of your code with a message
   - C) A database row
   - D) A user session
2. Why work on a branch instead of directly on main?
   - A) Branches are faster to type
   - B) Main cannot hold code
   - C) GitHub charges for main
   - D) To build and test changes without breaking the working version
3. What does CI typically do on every push?
   - A) Runs automated checks like lint, tests and build
   - B) Deletes old branches
   - C) Charges customers
   - D) Writes the code for you
4. Claude Code changed 25 files in one go. What is the safest practice?
   - A) Merge immediately, AI is always right
   - B) Delete the repo and start again
   - C) Review the diff in a pull request and let CI run before merging
   - D) Copy the files to production by hand
5. Where should the API key used by your CI evals be stored?
   - A) In the workflow YAML file
   - B) In the repository's encrypted secrets
   - C) In a public Gist
   - D) In the commit message
6. Why keep system prompts in the Git repository?
   - A) Prompts cannot be stored anywhere else
   - B) It makes the model faster
   - C) It hides them from the model
   - D) So prompt changes are reviewed, versioned and reversible like code
7. A bad commit reached production. What is the quickest safe recovery?
   - A) Revert the commit or roll back the deploy
   - B) Rewrite the whole feature tonight
   - C) Turn off the server
   - D) Ask users to clear their cache
8. What does branch protection on main enforce?
   - A) Nobody can read main
   - B) Main is deleted after merges
   - C) Changes need a pull request and passing checks before merging
   - D) Only the frontend can change

**Scenario:** Your team of three vibe-codes with Cursor and pushes directly to main. Last week a prompt edit made the support bot reply in the wrong language for six hours. Design a lightweight Git and CI workflow that would have caught it.

