# Layer 1: Frontend Foundations

The frontend is everything that runs in the user's browser or phone: layout, buttons, forms, and the chat window where your AI talks. It should look good and feel fast, but it must never hold secrets or make trusted decisions.

### What it is

The frontend is built from three languages. HTML gives structure (headings, inputs, buttons). CSS gives style (colours, spacing, layout on mobile vs desktop). JavaScript gives behaviour (what happens on click, fetching data, streaming AI replies). Frameworks like React, Next.js and Vue organise this into reusable components.

**Analogy:** the frontend is the restaurant's dining area. Menus, tables, lighting, the waiter taking your order. The cooking (backend) and the cold store (database) are behind the kitchen door, and customers never walk in there.

### Why it matters for AI apps

- **Anything in the frontend is public.** Users can open DevTools and read every line of JavaScript and every network request. An OpenAI or Anthropic key placed here will be stolen, often within hours.
- **AI replies are slow.** A 10-second wait feels broken. Streaming tokens as they arrive, plus loading states, makes the same response feel fast.
- **AI output is untrusted text.** Rendering model output as raw HTML can let injected scripts run in your user's browser.

### Core concepts

| Concept | What it means |
| --- | --- |
| Component | A reusable UI piece (ChatBubble, PromptInput) with its own markup, style and logic |
| State | Data the UI remembers right now: messages list, loading flag, input text |
| Responsive design | One layout that adapts to phone, tablet and desktop widths |
| Client-side vs server-side rendering | Page built in the browser (CSR) vs built on the server and sent ready (SSR), better for SEO and first load |
| Streaming UI | Showing AI tokens as they arrive instead of waiting for the full reply |
| Environment variables (public) | Values prefixed for the browser, like NEXT\_PUBLIC\_, are visible to everyone; only put non-secrets there |

### How it works

1. The user opens your URL; the browser downloads HTML, CSS and JavaScript.
2. The framework renders components and sets initial state (empty chat, input box).
3. The user types a prompt and hits send; state updates and a loading indicator appears.
4. The frontend calls **your own backend** endpoint (for example /api/chat), never the AI provider directly.
5. The backend streams the reply back; the frontend appends tokens to the message bubble as they arrive.

### Tool picks

| Need | Free to start | Scale-up option |
| --- | --- | --- |
| Framework | React with Vite | Next.js (SSR, API routes, Vercel-native) |
| Styling | Tailwind CSS | Tailwind + shadcn/ui component library |
| AI chat UI | Vercel AI SDK useChat hook | Custom streaming components |
| Generate UI fast | Lovable, Bolt, v0 | Hand-tuned code in Cursor or Claude Code |

### Mini build: a safe chat call from the browser

```javascript
// Frontend: call YOUR backend, never the AI provider directly
async function sendPrompt(prompt) {
  setLoading(true);
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt })
  });
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    appendToLastMessage(decoder.decode(value)); // stream tokens into UI
  }
  setLoading(false);
}
```

### Common mistakes

| Do | Don't |
| --- | --- |
| Keep every API key on the server | Put sk-... keys in frontend code or NEXT\_PUBLIC\_ variables |
| Stream AI replies and show a loading state | Freeze the UI for 10+ seconds with no feedback |
| Render AI output as text or sanitised Markdown | Inject model output with innerHTML or dangerouslySetInnerHTML |
| Validate inputs on the server too | Trust frontend validation as your only check |
| Test on a real phone | Design only for your laptop screen |

### Layer 1 exam

1. A user opens Chrome DevTools on your app. What can they see?
   - A) Only the HTML
   - B) Nothing, production code is hidden
   - C) All frontend JavaScript and every network request the page makes
   - D) Your database tables
2. Where should your OpenAI API key live?
   - A) In a NEXT\_PUBLIC\_ environment variable
   - B) On the server, read by your backend only
   - C) In localStorage after login
   - D) Minified inside the JavaScript bundle
3. Which technique makes a slow AI response feel fast?
   - A) Streaming tokens as they arrive
   - B) Adding a bigger font
   - C) Calling the model twice
   - D) Disabling CSS
4. What does "state" mean in a frontend framework?
   - A) The country the user is in
   - B) The server's CPU usage
   - C) Data the UI is currently holding, like messages and a loading flag
   - D) The database schema
5. Why is rendering raw model output with innerHTML risky?
   - A) It is slower than text
   - B) Injected scripts in the output could run in the user's browser
   - C) It breaks responsive design
   - D) It uses more tokens
6. What is the main benefit of server-side rendering (SSR)?
   - A) It removes the need for a backend
   - B) It hides API keys automatically
   - C) It makes the database faster
   - D) Faster first load and better SEO because the page arrives ready
7. Which of these belongs in the frontend?
   - A) The chat input box and message bubbles
   - B) Payment verification logic
   - C) The service-role database key
   - D) Deciding whether a user is an admin
8. Frontend form validation is...
   - A) Enough on its own
   - B) Only needed on mobile
   - C) Good for user experience, but the server must validate again
   - D) A security replacement for auth

**Scenario:** A client shows you their AI resume-writer built in Bolt. It calls the OpenAI API straight from a React component, and the key sits in a .env file prefixed VITE\_. Explain the risk in two sentences and describe the fix.

