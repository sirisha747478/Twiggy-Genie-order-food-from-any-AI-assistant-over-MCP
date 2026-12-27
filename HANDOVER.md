# Twiggy Genie — Developer Handover Guide

Welcome to **Twiggy Genie**, an AI-powered food ordering platform built for the India AI Open Round 2.

---

## 1. What Twiggy Genie Does

Twiggy Genie lets users order food using natural language (e.g., *"Order vegetarian spicy food under ₹300, deliver within 30 minutes, and make sure it contains no peanuts"*) while enforcing strict safety rules in backend code:
- **Dietary & Allergen Safety**: Never adds dishes containing a user's declared allergens or violating their diet (`veg`, `jain`, `eggetarian`, `nonveg`). For `jain` users, `jain_friendly` metadata is strictly required.
- **Two-Phase Order Confirmation**: `preview_order` creates a unique, user-bound, expiring `confirmation_id`. `place_order` rejects any order without a valid, unexpired `confirmation_id` matching the current user and cart. Orders above **₹2,000** require additional explicit confirmation.
- **Prompt Injection Defense**: Untrusted restaurant descriptions are sanitized and never override system rules, user preferences, or confirmation requirements.
- **Live Order Tracking**: A background simulator advances orders through `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` with real-time Server-Sent Events (SSE).

---

## 2. Technology Stack

- **Backend**: Node.js v22+, TypeScript, Express 5, Zod
- **Database**: SQLite via Node 22's built-in `node:sqlite` (`DatabaseSync` — zero native C++ build tools required)
- **Authentication**: `bcryptjs` password hashing + `jsonwebtoken` Bearer tokens stored in `auth_tokens`
- **MCP Server**: `@modelcontextprotocol/sdk` (`McpServer` + `StreamableHTTPServerTransport` at `/mcp`)
- **AI Agent**: In-process MCP client (`genieAgent.ts`) supporting `gemini` or `fallback` (deterministic NLU & MCP planner)
- **Frontend**: React 19, Vite, TypeScript, Lucide icons
- **Testing & Evals**: Vitest + `tsx` evaluation runner

---

## 3. Prerequisites

- **Node.js v22.14.0 or higher** (required for `node:sqlite`)
- **npm 10+**

---

## 4. Installation & Setup

1. Extract `twiggy-genie-handover.zip` into a working folder.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Create your local environment file from the template:
   ```bash
   cp .env.example .env
   ```
4. Seed the SQLite database (120 restaurants, 3,000 dishes, 3 demo users):
   ```bash
   npm run seed
   ```

---

## 5. Environment Variables (`.env`)

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `4000` | Backend API & MCP server port |
| `NODE_ENV` | `development` | Environment mode |
| `DB_PATH` | `./twiggy_genie.db` | SQLite database file path |
| `JWT_SECRET` | `change-me-...` | Secret used to sign Bearer tokens (**change in production**) |
| `TOKEN_TTL_SECONDS` | `604800` | Bearer token lifetime (7 days) |
| `CONFIRMATION_TTL_SECONDS` | `300` | Order `confirmation_id` expiry (5 minutes) |
| `HIGH_VALUE_THRESHOLD_INR` | `2000` | Threshold requiring extra explicit confirmation |
| `ORDER_SIMULATOR_INTERVAL_MS` | `5000` | Interval between simulated order status transitions |
| `LLM_PROVIDER` | `fallback` | `fallback` (no API key needed) or `gemini` |
| `LLM_MODEL` | `gemini-2.5-flash` | Gemini model name when `LLM_PROVIDER=gemini` |
| `GEMINI_API_KEY` | *(empty)* | **Required only if using `LLM_PROVIDER=gemini`** |
| `CORS_ORIGIN` | `http://localhost:5173` | Allowed frontend origin |

### API Keys to Configure
- **No API key is required** to run the app, tests, or evaluations in `fallback` mode.
- To enable live Gemini LLM responses, set `LLM_PROVIDER=gemini` and add your own `GEMINI_API_KEY` in `.env`.

---

## 6. Running the Application

### Development Mode (Frontend + Backend with Hot Reload)
```bash
npm run dev
```
- **Frontend Web App**: `http://localhost:5173`
- **Backend Commerce API**: `http://localhost:4000/api`
- **MCP Server (Streamable HTTP)**: `http://localhost:4000/mcp`
- **Health Check**: `http://localhost:4000/health`

### Production Mode
```bash
npm run build
npm start
```
In production, Express serves the built React app from `dist/client` on `http://localhost:4000`.

---

## 7. Demo Login Credentials

| Email | Password | City | Diet | Allergens |
| --- | --- | --- | --- | --- |
| `demo@twiggy.in` | `Password123!` | Bengaluru | `veg` | `peanut` |
| `jain@twiggy.in` | `Password123!` | Mumbai | `jain` | *(none)* |
| `nonveg@twiggy.in` | `Password123!` | Chennai | `nonveg` | `shellfish` |

You can also provision a fresh evaluation user + bearer token via `POST /api/eval/token` with `{ "profile": { "diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 300 } }`.

---

## 8. Testing the MCP Server

1. Start the server (`npm run dev` or `npm start`).
2. Log in via the Web App and open the **Profile & MCP** tab to copy your **Bearer Token** (or call `POST /api/auth/login`).
3. Connect **MCP Inspector** (or any Streamable HTTP MCP client):
   - **Transport**: `Streamable HTTP`
   - **URL**: `http://localhost:4000/mcp`
   - **Header**: `Authorization: Bearer <your-token>`
4. All 8 required tools are exposed: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

---

## 9. Running Tests & Evaluations

- **Unit & Integration Tests (Vitest)**:
  ```bash
  npm test
  ```
- **End-to-End Evaluation Suite (45 scenarios)**:
  ```bash
  npm run eval
  ```
  Generates `EVALUATION_REPORT.md` with task success rate, constraint violations, latency, and tool call metrics.

---

## 10. Known Limitations & Pending Tasks

1. **Live Gemini Verification Pending**: `GEMINI_API_KEY` was not configured in the local environment, so live Gemini API responses have not been tested against Google's endpoint yet (deterministic fallback mode is verified end-to-end).
2. **Additional LLM Adapters**: OpenAI and Anthropic provider keys are listed in `.env.example` as placeholders; only `gemini` and `fallback` are implemented in `src/server/agent/genieAgent.ts`.
3. **In-Memory Chat Sessions**: Conversation state (`chatSessions`) is held in memory per server process and resets on server restart.
