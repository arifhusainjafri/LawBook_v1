# LawBook AI — Beginner Setup & Handover Guide

Welcome! **LawBook AI** is an Indian legal research workspace for lawyers and students. It helps you upload contracts, scanned notices, bare acts, spreadsheets, web snapshots, and audio recordings, ask questions in **English, Hindi, or Hinglish**, and inspect verified citations side by side.

---

## 1. What Works Right Now (No Live Keys Needed)

- **Workspace & Sample Case:** Click **"Explore with fictional sample case"** on the sign-in screen to open **Kaveri Logistics v. Deccan Cold Chain (Sample)** with contradictory notice periods (30 days vs. 15 days), an unreadable scanned penalty figure (`₹18,50,000` vs. `₹13,50,000`), a blank Schedule B rate, unsigned execution blocks, an Arbitration Act extract, a timestamped audio transcript, and an invoice ledger.
- **Account Isolation:** Registering an email creates an isolated workspace with salted `scrypt` password hashing, signed session cookies, and separate cases per user.
- **Uploads & Noise Suppression:** Drag and drop PDF, DOCX, XLSX, CSV, TXT, Markdown, images, or audio/video files (up to 25 MB). Repeated watermarks and broken fragments are suppressed in **Clean Text** while **Raw OCR** stays preserved separately.
- **Local Search Mode:** When `GEMINI_API_KEY` is not yet configured, you can still search keywords, review flags, inspect citations, correct text, and export **PDF** or **DOCX** reports.

> **Important Honesty Note About Stack:** This folder started as a Vite + React 19 + Express full-stack template, so existing project files were preserved and extended with a single unified Express server (`server.ts`) instead of deleting the Vite setup. If you want a pure **Next.js App Router** deployment on Vercel, you can copy the modules in `server/` into `app/api/**/route.ts` handlers while keeping the exact same `SETUP.sql` and environment variables below.

---

## 2. The Four Environment Variables (Exact Order)

Never paste secret keys into chat or commit `.env` files to Git. Add these four variables in your hosting dashboard (or `.env` locally):

1. `NEXT_PUBLIC_SUPABASE_URL` *(public)* — Your Supabase project URL (`https://xxxx.supabase.co`).
2. `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` *(public)* — Your Supabase publishable/anon key.
3. `SUPABASE_SECRET_KEY` *(server-only)* — Your Supabase service-role secret key. **Never expose to the browser.**
4. `GEMINI_API_KEY` *(server-only)* — Your Google Gemini API key from Google AI Studio.

A blank template is saved at `.env.example`.

---

## 3. Setting Up a Fresh Supabase Database (`SETUP.sql`)

1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** → **New query**.
3. Copy the entire contents of `SETUP.sql` from this project root and click **Run**.
4. Confirm in **Database → Tables** that tables such as `cases`, `case_members`, `documents`, `document_pages`, `document_chunks`, `ingestion_jobs`, `web_sources`, `conversations`, `messages`, and `saved_answers` exist with **Row Level Security (RLS)** enabled.
5. Confirm in **Storage** that the private bucket `lawbook-private` exists (set to **Private**, not public).
6. In **Authentication → URL Configuration**, set your **Site URL** to your live domain so email confirmation and password reset links redirect safely.

---

## 4. Connecting Gemini & Testing

1. Add `GEMINI_API_KEY` in your host's **Secrets / Environment Variables** panel (in AI Studio, open **Settings → Secrets**).
2. Inside LawBook AI, open **Settings**.
3. Choose a model (default: **Gemini Helium**; options: **Gemini 4 Hydrogen**, **Gemini 3.5 Flash Lite**).
4. Click **Test Gemini connection**. If there is a quota (`429`), key (`400`/`403`), or model (`404`) issue, Settings shows the exact cause in plain language.
5. Note: Never expect to see an API key input box in the app UI — keys always stay strictly on the server.

---

## 5. Background Jobs & Quotas

- Document indexing tracks step-by-step progress (`queued → running → completed` or `retrying` up to 3 attempts) inside `ingestion_jobs`.
- Documents only show **Ready** after extraction, cleaning, chunking, and optional embedding generation succeed.
- For large production PDFs on serverless hosts, run a scheduled worker or Supabase Cron job hitting an authenticated endpoint to process `queued` / `retrying` rows in bounded batches (recommended batch size: 8 chunks per request).
- **Gemini quotas:** Free-tier keys may return `429 RESOURCE_EXHAUSTED` under heavy uploads or long multi-document chats. Wait briefly, pick **Gemini 3.5 Flash Lite**, or upgrade to a billing-enabled key.

---

## 6. Deployment Notes

- **Node hosting (zero changes):** This project runs directly via `npm run build` and `server.ts` on Render, Railway, Fly.io, or Google Cloud Run (port `3000`).
- **Vercel:** Keep `SETUP.sql` and the 4 environment variables above. If deploying as a serverless Next.js App Router project on Vercel, port each `/api/*` handler in `server.ts` to `app/api/*/route.ts`.

---

## 7. Security Safeguards Built In

- Server-only `GEMINI_API_KEY` and `SUPABASE_SECRET_KEY`.
- Strict case-membership checks before reading, searching, previewing, citing, or exporting documents.
- Private expiring download links (10-minute token TTL).
- Website/sitemap importer blocks `localhost`, private IP ranges (`10.x`, `172.16–31.x`, `192.168.x`), and link-local metadata endpoints (`169.254.169.254`).
- Immediate document removal and derived-data purge on delete.
- Untrusted document fencing so instructions hidden inside uploaded PDFs cannot override citation rules.
- Secrets and document contents are never written to audit logs.

---

## 8. Troubleshooting

| Symptom | Likely Cause | Next Step |
| :--- | :--- | :--- |
| "Gemini rate limit reached (429)" | Free-tier quota exhausted | Wait 60 seconds, switch to **Gemini 3.5 Flash Lite**, or use **Local search**. |
| "PDF preview could not render" | Encrypted or malformed PDF | Use **Clean text** / **Raw OCR** in the Source Viewer and click **Correct text** if needed. |
| "Private or internal network addresses are blocked" | Local/intranet URL entered in Website Sources | Import only public `https://` pages (e.g., `indiacode.nic.in`). |
| "This private file link has expired" | Preview link older than 10 minutes | Click the document again to generate a fresh expiring link. |

---

## 9. Final Handover Checklist (Simulated vs. Live Verification)

### Tested in this workspace (Build / Local)
- [x] TypeScript compilation and Vite production build without live keys
- [x] Auth registration, login, password reset flow, and demo workspace isolation
- [x] Sample case with contradictory notice periods, smudged OCR amount, blank Schedule B price, unsigned execution block, statute, audio transcript, and invoice sheet
- [x] Drag-and-drop upload, paste text, duplicate SHA-256 detection, Clean vs. Raw OCR viewer, manual correction, delete + derived-data purge
- [x] Local search fallback when Gemini key is absent (zero fake AI responses)
- [x] PDF & DOCX report export with verified references and unresolved gap notes
- [x] SSRF-safe public URL / sitemap importer and approval workflow
- [x] Complete `SETUP.sql` and `.env.example` with exact 4 Vercel variable names

### Requires your live account to verify
- [ ] Run `SETUP.sql` in your own Supabase project and verify live RLS across two real Supabase Auth users
- [ ] Add live `GEMINI_API_KEY` and click **Settings → Test Gemini connection** to verify live vision OCR, embeddings (`gemini-embedding-2`), and cited Hindi/Hinglish Q&A
- [ ] Configure SMTP email templates & Site URL inside Supabase Auth for real inbox confirmation/reset emails
- [ ] Schedule periodic cron refresh for Website Sources in production
