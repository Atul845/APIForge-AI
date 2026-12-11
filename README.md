# AI-Assisted API Documentation and Integration Test Generator

Analyzes an existing Express/Node.js backend, statically detects its routes,
validation schemas, and controller response shapes, then uses an LLM to fill
in the human-readable gaps (summaries, descriptions, examples) that static
analysis can't infer — producing a real OpenAPI 3.0 specification and a real
Jest + Supertest integration test suite.

## 1. Overview

Backend developers spend real time hand-writing Swagger specs and repetitive
CRUD test fixtures every time a new endpoint ships. This tool automates that:

```
Upload/point at an Express project
        ↓
Static analyzer detects routes, routers, middleware, validation schemas,
and controller response shapes (AST-based, not regex guessing)
        ↓
Structured (not raw source) data sent to an LLM for summaries/descriptions/examples
        ↓
Deterministic OpenAPI 3.0 spec + Jest/Supertest tests generated
        ↓
Review, run, and download from the dashboard
```

**Design principle carried through every layer:** the LLM never decides
*whether* a field exists, is required, or what type it is — that's always
static analysis. The LLM only adds prose (summaries, descriptions, examples)
on top of a structurally-correct skeleton. This is why generation still
produces a usable (if less polished) spec/test suite with zero LLM calls.

## 2. Architecture

```
api-doc-generator/
├── client/               React + Vite + Tailwind + Monaco + Swagger UI dashboard
├── server/
│   └── src/
│       ├── core/          Pure logic, no Express dependency — shared with the CLI
│       │   ├── routeParser.js        AST-based Express route + router-mount detection
│       │   ├── schemaDetector.js     Joi / express-validator / Zod field extraction
│       │   ├── controllerAnalyzer.js Static res.status().json() response detection
│       │   ├── llmService.js         OpenAI-compatible client, strict JSON, retry/repair
│       │   ├── openapiGenerator.js   Deterministic OpenAPI 3.0 builder
│       │   ├── testGenerator.js      Jest + Supertest file generation
│       │   ├── analyzePipeline.js    Orchestrates the above into one endpoint map
│       │   └── security.js           Zip-slip protection, path traversal checks
│       ├── services/       projectStore.js (in-memory), testRunner.js (sandboxed Jest exec)
│       ├── middleware/     upload.js (Multer + size/type limits)
│       └── routes/         projects.js — full REST API
├── cli/                    Commander CLI reusing the exact same server/src/core modules
├── sample-project/         Real, runnable Express app (users/products/orders) to demo against
└── generated/               CLI output directory (openapi.json, swagger.yaml, tests/)
```

Because the CLI `require()`s the server's `core/` modules directly rather than
duplicating logic, the CLI and the web UI can never silently disagree about
what a route or schema means.

## 3. Features

- **Route detection:** `app.get/post/put/patch/delete`, `express.Router()`,
  and cross-file `app.use('/prefix', router)` mounting, including the
  `require()` → mount chain (route file exports a router, entry file mounts
  it with a prefix).
- **Schema detection:** Joi, express-validator, and Zod — field names, types,
  required flags, and common constraints (email, min/max, enum). Anything not
  statically resolvable is explicitly marked so the UI never claims false
  certainty.
- **Controller response inference:** reads `res.status(code).json({...})`
  literally where possible; flags variable-based/DB-derived response bodies
  as lower confidence rather than guessing their shape.
- **OpenAPI 3.0 generation**, valid against the spec's `paths`/`components`
  structure, downloadable as JSON or YAML.
- **Swagger UI** rendering of the generated spec, in-app.
- **Jest + Supertest generation:** happy path, a validation-failure case per
  endpoint with required fields, and a 404 case for parameterized routes.
- **Sandboxed test execution:** generated tests run via a child `jest`
  process with a hard timeout, results parsed and shown per-assertion.
- **Monaco-based source viewer** with a file tree, read-only.
- **CLI** (`analyze`, `generate:docs`, `generate:tests`, `generate:all`) for
  scripting/CI use outside the dashboard.

## 4. Tech stack

- **Client:** React 18, Vite, Tailwind CSS, React Router, Axios, Monaco Editor, Swagger UI React, react-hot-toast
- **Server:** Express, `@babel/parser` + `@babel/traverse`, `openai` SDK, Multer + AdmZip, Jest + Supertest
- **CLI:** Commander, Chalk, the same core analysis modules as the server

## 5. Installation

Requires Node.js >= 18.

```bash
cd api-doc-generator
npm install
```

npm workspaces installs `client`, `server`, and `cli` together.

## 6. Environment setup

```bash
cp server/.env.example server/.env
```

Edit `server/.env`:

```
PORT=5000
LLM_API_KEY=          # your OpenAI (or OpenAI-compatible) key
LLM_MODEL=gpt-4o-mini
CLIENT_URL=http://localhost:5173
```

Everything works without `LLM_API_KEY` set — doc/test generation falls back
to pure static analysis and surfaces a clear warning in the UI instead of
failing silently.

## 7. Running the frontend

```bash
npm run dev:client
```
→ http://localhost:5173

## 8. Running the backend

```bash
npm run dev:server
```
→ http://localhost:5000, health check at `GET /api/health`

Or both together: `npm run dev`

## 9. Running the CLI

```bash
npm run cli -- analyze ./sample-project
npm run cli -- generate:docs ./sample-project --out ./generated
npm run cli -- generate:tests ./sample-project --out ./generated
npm run cli -- generate:all ./sample-project --out ./generated
```

Add `--no-llm` to any `generate:*` command to skip the LLM step entirely.

## 10. Using the sample project

The dashboard's Upload page has a second form, "Analyze a local path" — point
it at `../sample-project` (relative to where the server process runs) to
demo the full flow without zipping anything. This is the fastest path to a
working demo.

## 11. How LLM integration works

`server/src/core/llmService.js` sends a **structured JSON batch** of
statically-extracted endpoint data (method, path, detected schema fields,
detected response shapes) to an OpenAI-compatible chat completions endpoint
— never raw source code dumped wholesale. The system prompt requires strict
JSON output matching a fixed `LlmEnrichment` shape; if the model's response
doesn't parse or doesn't match, one repair round-trip is attempted before
falling back to static-only generation. The LLM is provider-agnostic — set
`LLM_BASE_URL` to point at any OpenAI-compatible endpoint.

## 12. How OpenAPI generation works

`openapiGenerator.js` builds `paths`, per-operation `parameters` (from
`:param` path segments), `requestBody` (from detected schema fields, with
`required` computed from what was statically detected — never from the LLM),
and `responses` (from detected controller response codes, defaulting
conservatively — e.g. 201 for POST — only when nothing was statically
detected). LLM enrichment, if available, only fills `summary`, `description`,
and `example` values on top of this already-valid structure.

## 13. How test generation works

`testGenerator.js` groups endpoints by resource (inferred from the last
non-parameter path segment) into one test file per resource. For each
endpoint it generates: a happy-path request using sample values derived from
the detected schema's types/formats, a validation-failure case that omits
the first required field, and a not-found case for parameterized routes.
Generated code never performs destructive operations beyond the single
request under test.

## 14. How to run generated tests

From the dashboard's Tests page, click **Run Tests** — the server writes the
generated files into an isolated temp directory, points them at the target
project's real app entry point (`app.js`/`server.js`/etc., auto-detected),
and runs Jest as a child process with a 30-second timeout. Results are parsed
per-assertion and shown pass/fail with failure messages.

Via the CLI, generated tests are written to `./generated/tests/` with a real
relative `require()` path already filled in — run them directly with
`npx jest ./generated/tests` from a directory where the target project's
`node_modules` (particularly `supertest`) is resolvable.

## 15. Troubleshooting

- **"LLM API key is not configured"** — expected until you set `LLM_API_KEY`
  in `server/.env`. Doc/test generation still works without it.
- **"Could not find app entry point"** when running tests — the analyzed
  project's entry file must `module.exports = app` **without** calling
  `app.listen()` in that same file (see `sample-project/app.js` /
  `server.js` for the pattern this tool expects).
- **Unresolved router mount** flagged in the Analysis page — the analyzer
  couldn't trace an `express.Router()` back to an `app.use()` call across
  files. The endpoint is still reported, unprefixed, rather than silently
  dropped or guessed.
- **Port conflicts** — change `PORT` in `server/.env` and the proxy target
  in `client/vite.config.js` together.

## 16. Security considerations

- Uploaded archives are extracted with zip-slip protection (every entry path
  is verified to resolve inside the destination directory before
  extraction), a max uncompressed size, and a max file count.
- Uploads are restricted to `.zip`, capped at 25MB.
- The `/file-content` endpoint resolves paths against the project root and
  rejects anything that escapes it.
- **Running generated tests still executes the analyzed project's own code**
  (its `app.js`, routes, controllers) in a child process — that's inherent
  to "run the generated integration tests" and is not a full OS-level
  sandbox (no container/VM isolation). Only run this against projects you
  trust, the same way you'd only run `npm test` locally on trusted code. The
  test runner does enforce a hard timeout to bound runaway processes.
- The LLM API key lives only in `server/.env` and is never sent to the
  client; the client never talks to the LLM provider directly.

## 17. Known limitations / what's simplified vs. the original spec

Documented honestly rather than glossed over:

- Schema-to-controller-file association uses filename/directory heuristics
  (matching a route file's resource name against `controllers/`, `schemas/`,
  etc. directories) rather than full module-graph resolution. Works
  reliably for the common `routes/`, `controllers/`, `schemas/` layout (as
  in `sample-project/`); unconventional layouts may need the schema/response
  shown as "not detected" and left to LLM inference.
- Controller response shape detection is static-literal-only — it reads
  `res.status(x).json({...})` where the object is a literal; it does not
  trace a variable like `user` back through a database call to infer its
  shape. This is intentional (see `controllerAnalyzer.js` comments) — it's
  the deliberate boundary between "safe to assert" and "LLM inference
  territory."
- The "Download All" tests action bundles files into a single combined
  `.txt` for convenience rather than a true `.zip` (no client-side zip
  library was added to keep the dependency list honest); individual files
  can be viewed/copied from the Monaco pane, and the CLI's `generate:tests`
  writes real separate `.js` files to disk.
- The in-memory project store (`projectStore.js`) means all projects/analyses
  are lost on server restart, per the original spec's explicit choice not to
  require a database for the MVP.

## 18. Future improvements

- True module-graph resolution for cross-file schema/controller association
  (replace the directory-heuristic matcher).
- Optional persistence layer (SQLite) behind the same `projectStore`
  interface, for projects that need to survive a restart.
- Container-level sandboxing for the test runner (e.g. a disposable Docker
  container per run) instead of a plain child process, for stronger
  isolation when analyzing untrusted code.
- Streaming LLM responses into the UI as enrichment completes, rather than
  waiting for the full batch.
