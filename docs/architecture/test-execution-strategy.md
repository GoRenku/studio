# Test Execution Strategy

Date: 2026-07-05

Status: implemented guidance

Role: architecture guidance

## Purpose

Renku Studio needs two things at the same time:

- a fast development loop that catches most mistakes while a feature is being
  built;
- high-confidence integration and e2e coverage that runs at the end, when the
  feature is ready for final verification.

The answer is not to delete valuable slow tests. The answer is to separate test
responsibilities, keep high-value slow tests in an explicit final gate, and make
sure the fast tests cover the domain rules that those slow tests usually expose.

The default development habit should be:

1. Run the smallest relevant fast tests while editing.
2. Add or update fast tests at the owning layer when a slow test exposes a bug.
3. Run integration and e2e suites once near the end, not repeatedly during every
   small code change.

## Implementation Status

Implemented on 2026-07-06 through
`plans/active/0117-test-execution-strategy-implementation.md`.

The repository now uses explicit fast, integration, browser e2e, and
live-provider e2e execution buckets. The implementation preserved protected
slow tests and moved them behind explicit commands instead of deleting or
weakening coverage.

## Current Status

The original investigation found about 220 test files under `packages/`.

Original test-file shape:

| Bucket | Count | Notes |
| --- | ---: | --- |
| Unit-ish and local contract tests | 127 | Source-adjacent Vitest tests, many with some filesystem setup. |
| React feature tests | 36 | jsdom component, hook, and projection tests. |
| Studio service tests | 4 | API client parsing and service-level DTO tests. |
| Studio route tests | 12 | Hono route tests, generally using fake project services. |
| Architecture tests | 5 | Static boundary and ownership checks. |
| Engines schema tests | 2 | Provider metadata and request-schema validation tests. |
| Integration tests | 8 | Core, CLI, and Studio integration tests. |
| E2E-shaped tests | 26 | Studio Playwright specs, live provider e2e tests, and Studio in-process `.e2e.test.*` suites. |

The important issue is not merely the number of tests. The important issue is
which suites are pulled into ordinary development commands.

### Root Commands

Root `pnpm test` runs package fast suites:

- Diagnostics tests.
- Core tests.
- Codex tests.
- CLI tests.
- Engines tests.
- Studio tests.
- Cloud tests.

Root `pnpm check` runs type checks, test type checks, lint, architecture
checks, the test-execution partition check, and the Renku Cloud parity
coverage check (`pnpm check:cloud-parity`). It does not run browser e2e.

Root `pnpm test:integration` runs deterministic local integration suites for
Core, CLI and Studio. Each suite run gets a temporary folder of its own (the
Vitest global setup `scripts/vitest-renku-tmpdir-cleanup.mjs` points
`TMPDIR` at it and removes it at the end), so suites can run side by side.

Root `pnpm test:final` runs:

```bash
pnpm check
pnpm test
pnpm test:integration
pnpm test:e2e:studio:smoke
```

Provider e2e remains separate and explicit.

### Core

`packages/core/vitest.config.ts` includes the fast source-adjacent suite:

```text
src/**/*.test.ts
```

Core integration tests run through:

```bash
pnpm --filter @gorenku/studio-core test:integration
```

The Core integration bucket contains database-backed workflows that are too
broad for source-adjacent tests, including screenplay FDX refresh. Media
generation ownership and provenance rules remain covered at their focused Core
modules with temporary project databases and no live provider call.

### Studio

`packages/studio/vitest.config.ts` includes fast server, service, React, hook,
UI, and architecture tests:

```text
server/**/*.test.ts
src/**/*.test.ts
src/**/*.test.tsx
```

The fast Studio config explicitly excludes `src/**/*.e2e.test.*`.

The in-process e2e-style files under `src/` now run through:

```bash
pnpm --filter @gorenku/studio test:integration
```

That integration bucket includes:

- `packages/studio/src/app/app.e2e.test.tsx`
- `packages/studio/src/features/generation-preview/generation-preview-dialog-host.e2e.test.tsx`

### Studio Browser E2E

Studio browser e2e uses Playwright under `packages/studio/e2e/tests`.

This suite is already separate from root `pnpm test`:

```bash
pnpm --dir packages/studio test:e2e:compat
pnpm --dir packages/studio test:e2e:smoke
pnpm --dir packages/studio test:e2e
```

The suite starts a real Studio test server, uses an isolated E2E Renku home, and
runs with one worker. That is appropriate for final browser verification, not
for routine inner-loop development.

`test:e2e:compat` compares the final desktop experience with locked screenshots
captured from the isolated pre-work checkout. It is required for backend
replacements that preserve UI behavior. Keep dynamic masks narrow and pair
every approved visible change with DOM/accessibility assertions.

### Engines

Engines already has separate commands for unit, integration, and live-provider
e2e tests:

```bash
pnpm --dir packages/engines test
pnpm --dir packages/engines test:integration
pnpm --dir packages/cli test:e2e
```

The live provider e2e tests under `packages/cli/tests/e2e` are correctly
outside the default CLI test command. They require saved provider keys and
may spend money or time. They should remain opt-in final checks.

Engines has no generic simulation integration suite. Provider protocol,
metadata/cache, file, retry, polling, recovery, output, and error behavior is
covered with deterministic fast tests. Credentialed live-provider tests remain
an explicit manual-only `test:e2e` surface.

### CLI

The CLI has focused command-handler tests in the fast suite. The large full
workflow contract test now lives at
`packages/cli/tests/integration/cli-workflows.test.ts` and runs through:

```bash
pnpm --filter @gorenku/studio-cli test:integration
```

That coverage is important because the CLI is a major contract. It remains in
the repository, but no longer mixes workflow-level checks into the normal CLI
fast test command.

The CLI integration bucket also holds
`packages/cli/tests/integration/skill-command-names.test.ts`, which reads the
studio-skills repository (`RENKU_SKILLS_REPOSITORY`, or `../studio-skills`)
and fails when a skill names a `renku` command that does not exist.

### Renku Cloud

Renku Cloud (plans 0258 and 0261) has the cloud package's fast tests, two
suites in Wrangler's local runtime, agent evals, real-account checks and a
coverage check. Each is listed with where it runs.

| Suite | Where | Command | Runs in |
|---|---|---|---|
| Cloud tests | `packages/cloud/src`, `packages/cloud/scripts` | `pnpm --filter @gorenku/studio-cloud test` | Root `pnpm test` |
| Local end-to-end check | `packages/cloud/scripts/local-end-to-end-check.mjs` | `pnpm --filter @gorenku/studio-cloud test:end-to-end` | On demand and before a cloud release |
| Q2 cloud browser suite | `packages/studio/e2e/cloud/`, `packages/studio/playwright.cloud.config.ts` | `pnpm test:e2e:cloud` | On demand and before a cloud release |
| Q3 agent evals | studio-skills `scripts/cloud-evals/` | `pnpm eval:cloud` in studio-skills | On demand and before a cloud release; uses paid model time |
| Q4 real-account checks | [`docs/operations/cloud-release-checks.md`](../operations/cloud-release-checks.md) | By hand | After each `pnpm deploy:cloud` |
| Q5 coverage check | `scripts/check-cloud-parity-coverage.mjs` | `pnpm check:cloud-parity` | Root `pnpm check` |

**Cloud tests** are deterministic and need no network. The test cloud
(`src/testing/test-cloud.ts`) runs the Worker's fetch with the AccountObject
and ProjectObjects as in-process objects over a Node stand-in for SQLite
Durable Object storage, an in-memory R2 bucket and the built static assets,
so the real agent tools, the real CLI commands, Studio's routes and the Codex
panels run as on Cloudflare. An MCP test client named as Codex
(`codex-mcp-client`) or Claude Code plays the AI app. The test cloud records
every object and R2 call with who made it, so tests hold requests to their
call budgets. Its `pretest` generates the bundle inputs, so Core must be
built first (`pnpm build:core`).

**The local end-to-end check** runs Core's bundled migrations in a Durable
Object from the oldest cloud database, then the Worker under Wrangler's local
runtime with fictional secrets and a temporary state folder, signed in through
the operator routes: Studio, the agent tools, the Codex panels, the sample
film, `renku cloud upload` and `download` with the CLI on this computer, the
downloads page and the history page. It prints each step's time.

**Q2 cloud browser suite** runs the Worker with `wrangler dev` on
`http://127.0.0.1:8797` (`RENKU_CLOUD_E2E_PORT`), with fictional secrets and
an empty state folder each run. Playwright is the person's browser and an MCP
test client the AI app, both signed in through the operator routes with an
operator token the configuration makes for the run; nothing reaches WorkOS
or Cloudflare. Its web server builds the bundle inputs first, so it runs the
code under test. It needs the studio-skills repository, whose Skills the
Worker bundles; without it every case is skipped with a message, and no
server starts. The staging recording cases use Google Chrome (WebCodecs).
One worker, no retries.

**Q3 agent evals** run Claude Code (`claude -p`) and the Codex CLI
(`codex exec`) headless with the Renku Cloud plugin. The cases are Markdown
files in `scripts/cloud-evals/cases/`, and pass or fail comes from the
project afterwards and the recorded calls, never from the transcript. For
each run the runner starts this repository's launcher,
`packages/cloud/tests/evals/serve-cloud-for-evals.mjs`, with the case's
fixture, agent files and Skills checkout, and reads one line of addresses
from it; run `pnpm build` first. The launcher:

- runs the Worker in Wrangler's local runtime as the local end-to-end check
  does, with the bundle inputs generated from the given Skills checkout and
  from a copy of `wrangler.jsonc` that replaces `@gorenku/studio-engines`
  with Engines and its fictional providers (`fictional-provider-engines.ts`),
  as the cloud tests compose them; the Worker's own code is unchanged;
- builds the fixture Project with renku on a temporary computer home, moves
  it into the eval person's account with `renku cloud upload` and opens it;
- gives the AI apps a Renku Cloud address on loopback that adds the person's
  agent token and records each initialize and tool call before forwarding to
  the Worker's `/mcp`, and the fake acme provider's MCP server, which records
  what it was sent, the links it fetched and how many jobs ran at once;
- answers the runner's `GET /records` after bringing the Project back to the
  computer (`renku cloud download`, then its `tmp/` folder as one
  `renku_download` archive), so the checks that read files see the Project as
  the agent left it; `POST /renku` runs renku on that copy.

`pnpm --filter @gorenku/studio-cloud test:eval-launcher` tests the launcher
itself, without an AI app. Every eval run spends model time, so it is never
part of a gate.

**Case ids.** Every scenario, end-to-end test and eval that proves a case of
the [Renku Cloud Parity](renku-cloud-parity.md) design names the case first:
`it('M2: seven sheets import in one batch')` or `test('G6: …')`. An eval lists
its cases in its front matter, `cases: [B1, C3]`, and a real-account check has
a `Cases: F6` line. The Q5 check reads every case id from the design's case
list and fails when one has no test, eval or check named with it, apart from
cases whose Suites cell is "None". It also reads the studio-skills repository
(`RENKU_SKILLS_REPOSITORY`, or `../studio-skills`).

## Test Tiers

Renku Studio should use four explicit tiers.

### Tier 1: Focused Fast Tests

Use during active editing.

These tests should usually finish in seconds and should be the first thing run
after a code change.

Examples:

```bash
pnpm --dir packages/core exec vitest run src/server/assets/generation-provenance.test.ts
pnpm --dir packages/studio exec vitest run src/features/movie-studio/shot-design/shot-design-media.test.ts
pnpm --dir packages/cli exec vitest run src/commands/generation/command.test.ts
pnpm --dir packages/engines exec vitest run src/providers/replicate/index.test.ts
```

Tier 1 tests should own most bug-catching during development.

Good Tier 1 tests:

- test pure domain functions directly;
- use mocked services at adapter boundaries;
- use fake timers instead of real sleeps;
- test DTO parsing and serialization without starting a real server;
- test React projections and hooks with mocked services;
- test CLI command handlers without invoking the whole CLI process;
- fail fast with clear assertions.

Tier 1 tests should avoid:

- Playwright;
- live provider calls;
- real generated-media provider routes;
- repeated full project creation when a pure input object is enough;
- real-time waits;
- broad matrix loops unless the matrix is cheap and local;
- testing a whole workflow when the bug belongs to one core function.

### Tier 2: Package Fast Suites

Use after the focused tests pass, before switching to another area.

Target commands:

```bash
pnpm --filter @gorenku/studio-core test
pnpm --filter @gorenku/studio-cli test
pnpm --filter @gorenku/studio-engines test
pnpm --filter @gorenku/studio test
```

These package commands run fast tests only.
They should not include Core integration tests, Studio in-process e2e tests, or
browser e2e tests.

Core and Studio now meet that target:

- Core package tests exclude `packages/core/tests/integration/**`.
- Studio package tests exclude `packages/studio/src/**/*.e2e.test.*`.

Those suites remain covered by explicit integration commands.

### Tier 3: Integration Suites

Use at the end of a feature, or when the current change directly touches the
integrated behavior.

Integration tests are still local and deterministic. They may use real project
databases, realistic project fixtures, Hono route stacks, in-process `fetch`,
and cross-layer service wiring. They should not require a browser or live
provider credentials.

Examples of Tier 3 coverage:

- Core database-backed screenplay refresh integration.
- CLI workflows against temporary Projects, including temporary Preview and
  focused media attachment.
- Studio in-process application integration.
- Studio take-state persistence through service/API paths.
- Studio route plus React integration where a route response is rendered by a
  real component.
- Engines provider retry behavior that intentionally validates retry timing or
  SDK integration, if it cannot be represented as a fast fake-timer unit test.

Target commands should be explicit, for example:

```bash
pnpm --filter @gorenku/studio-core test:integration
pnpm --filter @gorenku/studio-cli test:integration
pnpm --filter @gorenku/studio test:integration
```

Root `pnpm test:integration` runs the local deterministic integration gate.

### Tier 4: E2E Suites

Use at the final verification point, before declaring the work complete.

Studio browser e2e:

```bash
pnpm --dir packages/studio test:e2e:smoke
pnpm --dir packages/studio test:e2e
```

Engines live provider e2e:

```bash
pnpm --dir packages/cli test:e2e
```

Renku Cloud in Wrangler's local runtime, and agent evals (in studio-skills;
uses paid model time):

```bash
pnpm --filter @gorenku/studio-cloud test:end-to-end
pnpm test:e2e:cloud
cd ../studio-skills && pnpm eval:cloud
```

Tier 4 tests may be slow, use a real browser, use live provider credentials, or
depend on external service behavior. They should never be part of the default
development loop.

Live provider e2e should run only when the change touches provider adapters,
provider request/response contracts, metadata/schema mapping, or execution
behavior that cannot be proven with mocked protocol tests.

## Protected Slow Tests

Slow tests must earn their cost, but high-signal slow tests are assets. Do not
delete them merely to speed up development.

Protected examples:

- `packages/studio/src/app/app.e2e.test.tsx`
- `packages/studio/e2e/tests/smoke/*.spec.ts`
- provider e2e tests under `packages/cli/tests/e2e` when provider behavior
  is being changed intentionally.

The correct optimization for these tests is:

1. Keep the slow test as final verification.
2. Identify which domain rules it protects.
3. Add fast owner-layer tests for those rules.
4. Run the slow test once at the end, or when its exact integration surface is
   changed.

For example, the shared Preview and Inspection surfaces should retain final
browser coverage. Fast coverage around them should include Core temporary-file
review validation, safe provenance parsing, route serialization, and React
projection/navigation behavior.

When one of those fast tests fails, the full browser suite usually does not need
to be re-run until the final gate.

## When A Slow Test Finds A Bug

When a slow integration or e2e test finds a bug, do not make the slow test the
only regression coverage.

Use this loop:

1. Reproduce the failure in the slow test once.
2. Locate the owning layer for the rule.
3. Add or update a fast test at that layer.
4. Fix the bug in the owning layer.
5. Run the fast test repeatedly while editing.
6. Run the slow test again once after the fast test passes.

Example:

If browser Preview finds that a multi-request document cannot navigate, the
repeatable development loop should not be the full browser suite. The fast
regression should live in the shared review component or temporary review
document parser, depending on where the incorrect behavior was introduced.

## Current Risk Areas

### Integration Tests In Default Core Test

Core's default test command previously included `tests/**/*.test.ts`. That
pulled Core integration tests into ordinary
`pnpm --filter @gorenku/studio-core test` and root `pnpm test`.

Expected impact:

- small Core edits can trigger database-backed integration checks;
- agents may rerun the same slow integration suite several times during one
  feature;
- integration failures become the first feedback instead of a final confidence
  check.

Implemented direction:

- make source-adjacent Core tests the default fast suite;
- keep `packages/core/tests/integration/**` under an explicit
  `test:integration` command;
- keep the integration tests themselves unless a separate review proves a test
  has no meaningful contract.

### Studio In-Process E2E In Default Studio Test

Studio's default Vitest config previously included `src/**/*.e2e.test.ts` and
`src/**/*.e2e.test.tsx` because they matched `src/**/*.test.*`.

Expected impact:

- expensive, valuable final checks run too often;
- the slowest tests become the development loop instead of the final gate.

Implemented direction:

- keep the in-process e2e tests;
- exclude `src/**/*.e2e.test.*` from the fast Studio Vitest config;
- add a Studio integration command that explicitly includes those files.

### CLI Workflow Tests Mixed With Fast CLI Tests

The CLI's former top-level `cli.test.ts` is a broad workflow contract test. It
is valuable, but it is too broad to be the only default feedback mechanism for
many CLI changes.

Implemented direction:

- keep focused command handler tests in the fast suite;
- keep full command-line flows in the separate CLI workflow/integration suite;
- when a CLI workflow test fails, add a focused handler or core test for the
  owning rule.

### Real Sleeps And Placeholder Tests

Tests that wait on real time, such as retry tests that measure actual delay,
make the suite slower than necessary when fake timers can prove the same rule.

Skipped tests and `it.todo` entries do not slow the suite much, but they make
coverage status harder to read. They should be tracked as product or test debt,
not counted as coverage.

Recommended direction:

- prefer fake timers for retry and debounce behavior;
- keep skipped or todo tests only when they are an intentional marker tied to a
  current plan;
- do not remove placeholder tests as a speed tactic without owner approval.

## Recommended Command Model

Use this command model.

### Fast Development

Run the focused file first:

```bash
pnpm --dir packages/<package> exec vitest run path/to/file.test.ts
```

Then run the package fast suite:

```bash
pnpm --filter @gorenku/studio-core test
pnpm --filter @gorenku/studio-cli test
pnpm --filter @gorenku/studio-engines test
pnpm --filter @gorenku/studio test
```

Root fast suite:

```bash
pnpm test
```

Root `pnpm test` must remain fast. It should not
include Core integration, Studio in-process e2e, Studio browser e2e, or Engines
live provider e2e.

### Final Local Verification

Run once near the end:

```bash
pnpm test
pnpm test:integration
pnpm test:e2e:studio:smoke
```

Use full browser regression when the UI workflow changed materially:

```bash
pnpm test:e2e:studio
```

Use Engines live provider e2e only for provider-facing changes:

```bash
pnpm --dir packages/cli test:e2e
```

### Full Release Or PR Gate

The highest-confidence local gate should be:

```bash
pnpm check
pnpm test
pnpm test:integration
pnpm test:e2e:studio
```

Provider e2e remains separate because it may require credentials, network, and
cost approval.

A change to Renku Cloud (`packages/cloud`, or a composition input another
package gives it) also runs, once, near the end:

```bash
pnpm --filter @gorenku/studio-cloud test:end-to-end
pnpm test:e2e:cloud
cd ../studio-skills && pnpm test && pnpm eval:cloud
```

After the person deploys with `pnpm deploy:cloud`, work through
[cloud release checks](../operations/cloud-release-checks.md) with real
accounts.

## Coverage Expectations By Layer

### Core

Fast Core tests should catch most domain mistakes before integration tests run.

Fast coverage should exist for:

- the accepted settings and credential inventories;
- temporary review-document validation and safe local-media resolution;
- exact Asset-level generation provenance;
- focused attachment ownership and provenance;
- Dialogue Audio, Scene Storyboard, Shot, and copied-image use cases;
- structured diagnostics for invalid state;
- focused Shot Plan authoring, Shot order/membership, image selection,
  selected-only independent copy, and recoverable exclusive-owner lifecycle.

Core integration should remain for:

- broad database-backed workflows through `ProjectDataService` that are too
  expensive or cross-cutting for source-adjacent tests.

### Studio Server

Fast route tests should keep handlers thin:

- parse HTTP input;
- call core or a fake project service;
- serialize the response;
- translate structured errors.

Route tests should not become domain-rule tests. If a route test needs real
project state to prove a domain invariant, the invariant probably belongs in a
Core fast test plus a smaller route serialization test.

### Studio React

Fast React tests should cover:

- projection and formatting functions;
- component rendering from supplied DTOs;
- service-call intent;
- save state and error rendering;
- hooks with mocked services.

Browser e2e should cover:

- navigation;
- real browser event behavior;
- end-to-end project selection;
- critical user workflows where route, React, browser, and storage all need to
  agree.

### CLI

Fast CLI tests should cover:

- argument parsing;
- command handler dispatch;
- structured diagnostics formatting;
- calls into core service contracts using mocks.

CLI integration should cover:

- full command flows against a real temporary project;
- JSON output contracts;
- agent-facing command behavior that is hard to prove through handler tests
  alone.

### Engines

Fast Engines tests should cover:

- provider request and metadata-schema validation;
- provider payload mapping;
- retry policy with fake timers;
- output normalization and download handling;
- provider adapter contracts using mocked SDK responses.

Integration and e2e should cover:

- provider SDK integration that cannot be represented locally;
- live provider request/response contracts;
- credential-gated generation behavior.

## Agent And Developer Rules

During feature development:

- Do run the narrowest relevant fast test first.
- Do run package fast tests after focused tests pass.
- Do not repeatedly run Core integration, Studio in-process e2e, Studio
  Playwright, or Engines live provider e2e during small edits.
- Do not delete high-value slow tests to improve loop time.
- Do add fast owner-layer coverage when a slow test catches a bug.
- Do run relevant integration/e2e suites once at the end.
- Do explain which final suites were skipped when a change is not relevant to
  them.

For example:

- A Core cost projection change should run focused Core cost tests repeatedly,
  then Core package tests, then the estimate-related integration/final checks
  once.
- A Studio React formatting change should run the component/projection tests
  repeatedly, then Studio package tests, then browser smoke only if the rendered
  workflow changed.
- A provider adapter change should run fast adapter tests repeatedly, then
  Engines package tests, then provider integration/e2e with credentials at the
  end.

For the desktop Shot Plans surface, fast coverage belongs at each owner:
Core selection and Asset invalidation, Hono response serialization, browser
request contracts, shared card primitives, and focused React projections. The
final browser journey runs once at 1440×900 and 1024×900 and covers collection
entry, in-page detail and Back, rail selection/resizing, candidate
selection/delete, Brief/Description, media/glossary dialogs, direct reload, and
resource-driven delete/restore. Detail verification must confirm that the Scene
heading remains the only page heading, the Scene tabs remain visible, Back uses
the existing header action slot, the exact Shot title is not embellished, Beat
chips read only `Beat N` in a separate row directly beneath the Shot title, and
Brief cards use one fixed width and wrap without shrinking or stretching.
Compare production screenshots directly with the accepted paired references;
do not add a mobile viewport to this journey.

## Implementation Checklist For The Split

- [x] Add explicit Core integration config and command for
  `packages/core/tests/integration/**`.
- [x] Keep Core default tests focused on source-adjacent fast tests.
- [x] Add explicit Studio integration config and command for
  `packages/studio/src/**/*.e2e.test.*`.
- [x] Keep Studio default tests focused on server route tests, service unit tests,
  React feature tests, and local utility tests.
- [x] Preserve app and Generation Preview integration tests as protected final
  checks.
- [x] Audit fast tests around the highest-value Beat and Shot-authoring rules so
  developers do not need to run integration tests repeatedly.
- [x] Split CLI broad workflow tests from fast command-handler tests when the CLI
  test suite becomes a development-loop bottleneck.
- [x] Keep provider protocol tests deterministic and leave paid provider checks
  in the manual-only Engines e2e bucket.
- [x] Add root `test:integration` and `test:final` scripts only after package-level
  split commands exist.
- [x] Document which final suites are required for each kind of change.

## Summary

The suite has good coverage, and its execution boundaries are now explicit.
Core integration tests, CLI workflow tests, Studio in-process e2e tests, Studio
browser e2e tests, and Engines live-provider e2e tests are all available through
named commands instead of leaking into every ordinary package test command.

The target model is:

- fast tests during development;
- explicit integration suites at the end;
- browser and live-provider e2e only as final verification;
- no deletion of valuable slow tests as a substitute for better fast coverage.

The most important practical rule is:

> If a slow test is valuable, keep it. Then add fast owner-layer coverage so the
> slow test only needs to run at the end.
