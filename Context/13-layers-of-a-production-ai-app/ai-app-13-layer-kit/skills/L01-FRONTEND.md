# L01 Frontend Skill

> React + TypeScript + Vite + Tailwind + Framer Motion. Streaming AI UI. Zero secrets in the browser.

---

## Rules

- The frontend calls **only our backend** (`VITE_API_URL`). Never an LLM provider.
- `VITE_*` variables are public. Only URLs and public DSNs go there.
- AI output is rendered as text or sanitised Markdown, never raw HTML.
- Every AI action shows a loading state and streams tokens.
- Every page works at 375px (phone) and 1280px (laptop).

---

## Structure

```
frontend/src/
├── main.tsx              # entry (Orchestrator wires monitoring here)
├── App.tsx               # routes
├── components/ui/        # Button, Card, Input, PageWrapper, Spinner, UsageMeter
├── components/layout/    # Navbar, Sidebar, AppShell
├── features/<module>/    # pages + components per module
├── hooks/                # useAuth, useStream, useApi
├── services/api.ts       # axios client + interceptors
├── context/AuthContext.tsx
└── types/index.ts
```

---

## API Client (with refresh + 429 handling)

```typescript
// services/api.ts
import axios, { AxiosError } from "axios";

export const api = axios.create({ baseURL: import.meta.env.VITE_API_URL, withCredentials: true });

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("access_token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (r) => r,
  async (error: AxiosError) => {
    const original = error.config as typeof error.config & { _retry?: boolean };
    if (error.response?.status === 401 && original && !original._retry) {
      original._retry = true;
      const { data } = await axios.post(`${import.meta.env.VITE_API_URL}/api/v1/auth/refresh`, {}, { withCredentials: true });
      localStorage.setItem("access_token", data.access_token);
      return api(original);
    }
    if (error.response?.status === 429) {
      const wait = error.response.headers["retry-after"] ?? "a few";
      return Promise.reject(new Error(`Limit reached. Try again in ${wait} seconds.`));
    }
    return Promise.reject(error);
  }
);
```

---

## Streaming Hook

```typescript
// hooks/useStream.ts
import { useState, useCallback } from "react";

export function useStream(path: string) {
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (body: Record<string, unknown>) => {
    setText(""); setError(null); setLoading(true);
    try {
      const res = await fetch(`${import.meta.env.VITE_API_URL}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("access_token") ?? ""}`,
        },
        body: JSON.stringify(body),
      });
      if (res.status === 429) throw new Error("Daily limit reached. Upgrade or try tomorrow.");
      if (!res.ok || !res.body) throw new Error("Something went wrong. Please retry.");
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        setText((t) => t + decoder.decode(value, { stream: true }));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  }, [path]);

  return { text, loading, error, run };
}
```

---

## Safe Rendering of AI Output

```tsx
// components/ui/AIMessage.tsx
import ReactMarkdown from "react-markdown";
import rehypeSanitize from "rehype-sanitize";

export const AIMessage = ({ content }: { content: string }) => (
  <div className="prose prose-sm max-w-none">
    <ReactMarkdown rehypePlugins={[rehypeSanitize]}>{content}</ReactMarkdown>
  </div>
);
```

---

## Motion UI Kit (minimum set)

```tsx
// components/ui/PageWrapper.tsx
import { motion } from "framer-motion";
export const PageWrapper = ({ children }: { children: React.ReactNode }) => (
  <motion.main initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mx-auto max-w-5xl p-4 md:p-8">
    {children}
  </motion.main>
);

// components/ui/Button.tsx
export const Button = ({ loading, children, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean }) => (
  <motion.button whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }} disabled={loading || p.disabled}
    className="rounded-xl bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-50" {...p}>
    {loading ? "Thinking..." : children}
  </motion.button>
);
```

`UsageMeter` reads `GET /api/v1/usage/me` and shows `used / limit` for today.

---

## Dependencies

```bash
npm create vite@latest frontend -- --template react-ts
cd frontend && npm i axios react-router-dom framer-motion react-markdown rehype-sanitize clsx
npm i -D tailwindcss @tailwindcss/vite vitest @testing-library/react @testing-library/jest-dom jsdom eslint
```

---

## Definition of Done (L01)

- [ ] No provider key, secret, or service URL with credentials in `frontend/` (grep `sk-`, `key`, `secret`)
- [ ] All AI calls go to our backend; streaming UI with loading + error states
- [ ] AI output rendered via sanitised Markdown only
- [ ] 401 → silent refresh; 429 → friendly limit message
- [ ] Usage meter visible on dashboard
- [ ] Responsive at 375px and 1280px
- [ ] `npm run lint && npm run type-check && npm test` pass, no `any`
