# Layer 4: Auth & Permissions

Authentication proves who the user is; authorization decides what that user may do. Get both from a proven provider, check them on the server for every request, and never build password storage yourself.

### What it is

**Authentication (AuthN)** is login: email and password, magic link, Google sign-in, OTP. After it succeeds, the user gets a session, usually a signed token such as a JWT. **Authorization (AuthZ)** is permission: can this user read this chat, use the GPT-5 model, open the admin page? Roles (free, pro, admin) and ownership rules (user\_id matches) drive these decisions.

**Analogy:** authentication is the security guard checking your ID at the office gate and giving you a visitor badge. Authorization is the badge itself: it opens floor 3 but not the server room. Showing a badge at the gate does not mean every door opens.

### Why it matters for AI apps

- **Every AI call costs money, so anonymous access is expensive.** Requiring login lets you tie usage to a person and enforce plan limits.
- **Plans live in authorization.** "Free users get 20 messages a day on the small model; Pro users get the big model" is an AuthZ rule checked on the server.
- **Agents act on behalf of users.** When your agent reads Gmail or Drive through OAuth, it must use only that user's tokens and only the scopes they approved.

### Core concepts

| Concept | What it means |
| --- | --- |
| Authentication vs authorization | Who you are vs what you can do |
| Session / JWT | A signed token proving the user logged in; the server verifies the signature on each request |
| OAuth | Letting users log in with Google or GitHub, or grant your app access to their data with limited scopes |
| Role | A label like free, pro or admin that maps to a set of permissions |
| Least privilege | Give each user, key and service only the access it needs, nothing more |
| MFA | Multi-factor authentication: a second proof like an OTP or authenticator app |

### How it works

1. User signs in through the auth provider (Supabase Auth, Clerk); passwords are hashed and stored by the provider.
2. Provider issues a session token, stored in a secure cookie or managed by the provider SDK.
3. Every request to your backend sends that token.
4. Backend verifies the token's signature and expiry, then loads the user's id and role.
5. Backend checks permission for this specific action (owns this chat? on Pro plan?) and returns 401 or 403 if not.

### Tool picks

| Need | Free to start | Scale-up option |
| --- | --- | --- |
| Auth for Postgres apps | Supabase Auth | Supabase Auth with custom claims and MFA |
| Drop-in auth UI | Clerk free tier | Clerk Pro with organisations |
| Next.js auth library | Auth.js (NextAuth) | Auth.js with database sessions |
| Enterprise SSO | Google Workspace OAuth | WorkOS, Auth0 for SAML/SSO |
| Indian phone OTP | Supabase phone auth with an SMS provider | MSG91, Twilio Verify |

### Mini build: protect an endpoint and check the plan

```javascript
// app/api/chat/route.js (Next.js + Supabase)
import { createClient } from "@/lib/supabase/server";

export async function POST(req) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser(); // verifies token
  if (!user) return new Response("Login required", { status: 401 });

  const { data: profile } = await supabase
    .from("profiles").select("plan").eq("id", user.id).single();

  const { model } = await req.json();
  if (model === "large" && profile.plan !== "pro") {
    return new Response("Upgrade to Pro for this model", { status: 403 });
  }
  // ...call the AI model for this user
}
```

### Common mistakes

| Do | Don't |
| --- | --- |
| Use a proven auth provider | Store passwords yourself, or worse, in plain text |
| Verify the session on the server for every request | Hide buttons in the UI and call that security |
| Read the user id from the verified token | Trust a user\_id sent in the request body |
| Store role and plan in your database or signed claims | Store "isAdmin: true" in localStorage |
| Request the minimum OAuth scopes | Ask for full Gmail access when you only need to send |
| Turn on MFA for admin accounts | Share one admin login across the team |

### Layer 4 exam

1. What is the difference between authentication and authorization?
   - A) They are the same thing
   - B) AuthN proves who you are; AuthZ decides what you can do
   - C) AuthN is for admins only
   - D) AuthZ happens in the browser, AuthN on the server
2. The "Admin" button is hidden for normal users in the UI. Is the admin API now protected?
   - A) Yes, hidden means safe
   - B) Yes, if the CSS is minified
   - C) No, the server must still check the user's role
   - D) Only on mobile
3. A request body contains user\_id: 42. What should the backend use as the user's id?
   - A) The id from the verified session token
   - B) The user\_id in the body
   - C) A random id
   - D) The IP address
4. What does least privilege mean?
   - A) Give everyone admin to save time
   - B) Free users get no access at all
   - C) Only the CEO can log in
   - D) Each user, key or service gets only the access it needs
5. Your AI agent needs to send emails from a user's Gmail. Which OAuth approach is best?
   - A) Request only the send scope the feature needs
   - B) Request full mailbox read, write and delete
   - C) Ask the user for their Gmail password
   - D) Use your own Gmail for everyone
6. A free user calls the Pro-only model endpoint directly with curl. What should happen?
   - A) It works, since the UI hides the option
   - B) Server returns 403 after checking the plan
   - C) Server returns 200 and charges later
   - D) The browser blocks it
7. What is a JWT?
   - A) A JavaScript testing tool
   - B) A database type
   - C) A signed token that carries identity claims and can be verified
   - D) A CSS unit
8. Which accounts should have MFA turned on first?
   - A) None, it annoys users
   - B) Only free users
   - C) Test accounts
   - D) Admin and owner accounts, including cloud and database dashboards

**Scenario:** Your SaaS has free and pro plans. A free user discovers that changing "plan": "free" to "pro" in the request body unlocks the GPT-class model. Explain the root cause and how you would redesign the plan check.

