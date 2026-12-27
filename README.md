# Twiggy Genie — AI-Powered Food Ordering Platform

Twiggy Genie is a full-stack AI food ordering platform built for the **India AI Open Round 2**, combining:
1. **Twiggy Commerce API** (Express + TypeScript + SQLite via Node 22 `node:sqlite`)
2. **Twiggy MCP Server** (Streamable HTTP at `/mcp` using `@modelcontextprotocol/sdk` with Bearer auth)
3. **Genie AI Agent & Web App** (React + Vite + TypeScript with SSE streaming, visible tool-call traces, live cart, and live order lifecycle tracking)

## Quick Start

### 1. Prerequisites
- **Node.js v22.14+** (uses built-in `node:sqlite` — no native C++ compilation required)
- **npm 10+**

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment
Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```
By default, `LLM_PROVIDER=fallback` runs the documented deterministic NLU & MCP planner (requires zero external API keys). To use Gemini, set `LLM_PROVIDER=gemini` and `GEMINI_API_KEY=...`.

### 4. Seed the Database
```bash
npm run seed
```
This seeds **120 restaurants**, **3,000 dishes** from `data/`, and **3 demo user accounts**.

### 5. Run Locally (Development)
```bash
npm run dev
```
- **Web App**: `http://localhost:5173`
- **Commerce API**: `http://localhost:4000/api`
- **MCP Server (Streamable HTTP)**: `http://localhost:4000/mcp`
- **Health Check**: `http://localhost:4000/health`

### Production Build & Run
```bash
npm run build
npm start
```

## Demo Login Credentials
| Email | Password | City | Diet | Allergens |
| --- | --- | --- | --- | --- |
| `demo@twiggy.in` | `Password123!` | Bengaluru | `veg` | `peanut` |
| `jain@twiggy.in` | `Password123!` | Mumbai | `jain` | none |
| `nonveg@twiggy.in` | `Password123!` | Chennai | `nonveg` | `shellfish` |

## Connecting with MCP Inspector / MCP Client

1. Start the server (`npm run dev:server` or `npm start`).
2. Log in via the Web App (or `POST /api/auth/login`) and copy your **Bearer Token** from the **Profile & MCP** tab.
3. In **MCP Inspector**:
   - **Transport**: `Streamable HTTP`
   - **URL**: `http://localhost:4000/mcp`
   - **Header**: `Authorization: Bearer <your-token>`
4. Exposed MCP Tools (8):
   - `search_restaurants`
   - `get_menu`
   - `add_to_cart`
   - `view_cart`
   - `preview_order`
   - `place_order`
   - `track_order`
   - `cancel_order`

## Testing & Evaluation

- **Unit & Integration Tests** (guardrails, user isolation, confirmation ID security, real MCP Streamable HTTP client):
  ```bash
  npm test
  ```
- **End-to-End Evaluation Suite** (40 `data/intents.json` scenarios + 5 adversarial cases):
  ```bash
  npm run eval
  ```
  Generates [`EVALUATION_REPORT.md`](file:///d:/Siri%20Assesment/EVALUATION_REPORT.md).

## Known Limitations & Feature Status
- **Implemented & Verified**: Auth & user profiles (`veg`, `jain`, `eggetarian`, `nonveg`), Commerce API, Haversine ETA model, Order Simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`), Streamable HTTP `/mcp` server with 8 tools, Genie AI Agent (Gemini + deterministic fallback), SSE streaming chat & order tracking, "Your usual order", React frontend, 9 Vitest tests, 45-case evaluation suite.
- **Limitations**: OpenAI and Anthropic provider adapters are stubbed in `.env.example` (`gemini` and `fallback` are implemented in `genieAgent.ts`). Chat session history is stored in memory per server process.

## AI Usage Disclosure
This project was engineered with AI coding assistance for scaffolding, TypeScript implementation, test authoring, and documentation, with all tests and evaluations executed and verified locally against the supplied dataset.

## Deploy to Render

This repository includes a `render.yaml` Blueprint for a single-service deployment. The Express server serves the built React app and exposes the API and MCP endpoint on the same origin.

1. Push this repository to GitHub.
2. In Render, choose **New + → Blueprint** and select this repository.
3. Review the `twiggy-genie` web service and its persistent disk, then deploy.
4. Open the generated `https://<your-service>.onrender.com` URL. Check `https://<your-service>.onrender.com/health` for the health response.
5. The MCP endpoint is `https://<your-service>.onrender.com/mcp`. Authenticate with a Bearer token from the app's Profile & MCP section.

**Persistence note:** SQLite is configured at `/var/data/twiggy_genie.db`. Keep the persistent disk mounted at `/var/data`; without it, user accounts and orders can be lost when the service is recreated. The Blueprint uses a paid Render instance because persistent disks are not available on the free web-service tier.

**LLM mode:** The default `fallback` provider requires no API key. To enable Gemini, set `LLM_PROVIDER=gemini` and add `GEMINI_API_KEY` in the Render environment settings. Never commit `.env` or API keys.
