import assert from "node:assert/strict";
import test from "node:test";
import { main, parseArgs } from "./ci-status.mjs";

test("the report accepts the full 1 to 90 day range and explicit repository names", () => {
  for (const days of [1, 90]) {
    assert.deepEqual(parseArgs([".github", "--org=example-org", `--days=${days}`, "my_app"]), {
      days,
      org: "example-org",
      repos: [".github", "my_app"],
    });
  }
  for (const days of ["", "0", "1.5", "91", "abc"]) {
    assert.throws(() => parseArgs([`--days=${days}`]), /--days takes 1 to 90/);
  }
  assert.throws(() => parseArgs(["--org=owner/repo"]), /not an organization name/);
  assert.throws(() => parseArgs(["owner/repo"]), /usage/);
});

// Each array entry is an active workflow. Null means no run has been recorded on main.
function report(repos) {
  return main([], new Date("2026-12-12T00:00:00Z"), (path) => {
    if (path.startsWith("orgs/")) return Object.keys(repos).map((name) => ({ name }));
    const workflows = repos[path.split("/")[2]];
    if (path.includes("/workflows?"))
      return { workflows: workflows.map((_, id) => ({ id, name: "Job " + id, state: "active" })) };
    const run = path.match(/workflows\/(\d+)\/runs/);
    if (!run) return { total_count: 0, workflow_runs: [] };
    const conclusion = workflows[run[1]];
    return {
      workflow_runs: conclusion
        ? [{ name: "Job " + run[1], status: conclusion === "running" ? "in_progress" : "completed", conclusion }]
        : [],
    };
  });
}

test("pagination follows full pages even when every item on them is archived or inactive", () => {
  const output = main([], new Date(), (path) => {
    const page = new URL(path, "https://api.github.com").searchParams.get("page");
    if (path.startsWith("orgs/")) return page === "1" ? Array(100).fill({ archived: true }) : [{ name: "app" }];
    if (path.includes("/workflows?"))
      return { workflows: page === "1" ? Array(100).fill({ state: "disabled" }) : [{ state: "active", id: 9 }] };
    if (path.includes("/workflows/")) assert.match(path, /workflows\/9\/runs/);
    return { total_count: 0, workflow_runs: [] };
  });
  assert.match(output, /Missing main run data for: app\./);
  assert.match(output, /may be PR-only\): 9/);
});

test("empty lists and absent main runs cannot signal success", () => {
  for (const input of [{}, { empty: [] }, { empty: [null] }]) assert.doesNotMatch(report(input), /green/);
  assert.match(report({ empty: [null] }), /no run data.*Job 0/);
});

test("the summary retains gaps alongside failures and PR-only workflows", () => {
  const output = report({ docs: ["success", null], broken: ["failure"], empty: [] });
  assert.match(output, /1 workflow is red on main/);
  assert.match(output, /Missing main run data for: docs, empty/);
  assert.match(output, /may be PR-only\): Job 1/);
  assert.doesNotMatch(output, /Every workflow/);
});

test("only complete success is green", () => {
  assert.match(report({ ok: ["success"] }), /Every workflow/);
  for (const outcome of ["running", "cancelled", "failure"]) assert.doesNotMatch(report({ app: [outcome] }), /green/);
});

// Model the Actions API's status filter and page boundaries independently of the report.
function windowReport(runs, firstAttempts = {}) {
  return main(["--days=7", "app"], new Date("2026-12-12T00:00:00Z"), (path) => {
    const { pathname, searchParams } = new URL(path, "https://api.github.com");
    const actions = "/repos/abnormalhq/app/actions";
    if (pathname === actions + "/workflows") return { workflows: [] };
    const attempt = pathname.match(/\/runs\/(\d+)\/attempts\/1$/);
    if (attempt) {
      assert.ok(Object.hasOwn(firstAttempts, attempt[1]), `unexpected attempt lookup: ${path}`);
      return { conclusion: firstAttempts[attempt[1]] };
    }
    assert.equal(pathname, actions + "/runs");
    assert.equal(searchParams.get("created"), ">=2026-12-05");
    const status = searchParams.get("status");
    const matches = status ? runs.filter((run) => run.conclusion === status) : runs;
    const page = Number(searchParams.get("page") ?? 1);
    const size = Number(searchParams.get("per_page"));
    assert.ok(page >= 1 && page <= 10 && size === 100, path);
    if (runs.length <= 1000) assert.equal(status, null, "the complete run list already contains every failure");
    return { total_count: matches.length, workflow_runs: matches.slice((page - 1) * size, page * size) };
  });
}

function run(id, conclusion, overrides = {}) {
  return {
    id,
    conclusion,
    name: "Build",
    head_branch: "main",
    run_attempt: 1,
    created_at: "2026-12-10T12:00:00Z",
    html_url: `https://example.org/runs/${id}`,
    ...overrides,
  };
}

test("all failure types count, but only the latest main failure supplies the table link", () => {
  const output = windowReport([
    run(1, "failure", { head_branch: "feature", created_at: "2026-12-12T00:00:00Z" }),
    run(2, "timed_out", { created_at: "2026-12-11T00:00:00Z" }),
    run(3, "startup_failure"),
    run(4, "failure", { name: "Lint | Docs", head_branch: "docs" }),
    run(5, "cancelled"),
    run(6, "success"),
  ]);
  assert.match(output, /Runs in the window: 6, failed: 4 \(66\.7%\)/);
  assert.ok(output.includes("| Build | 2 | 1 | [2026-12-11](https://example.org/runs/2) |"));
  assert.ok(output.includes("| Lint \\| Docs | 0 | 1 |  |"));
});

test("only a success after a red first attempt is reported as flaky", () => {
  const output = windowReport(
    [
      run(1, "success", { run_attempt: 3 }),
      run(2, "success", { run_attempt: 2 }),
      run(3, "success", { run_attempt: 2 }),
      run(4, "failure", { run_attempt: 2 }),
      run(5, "success"),
    ],
    { 1: "timed_out", 2: "success", 3: "cancelled" },
  );
  assert.ok(
    output.includes(
      "Passed only on a re-run (likely flaky): [Build 2026-12-10](https://example.org/runs/1/attempts/1).",
    ),
  );
  assert.doesNotMatch(output, /runs\/[2-5]\/attempts/);
});

test("a short second page still contributes failures and re-runs", () => {
  const output = windowReport(
    [...Array.from({ length: 101 }, (_, i) => run(i, "failure")), run(101, "success", { run_attempt: 2 })],
    { 101: "failure" },
  );
  assert.match(output, /Runs in the window: 102, failed: 101 \(99\.0%\)/);
  assert.match(output, /runs\/101\/attempts\/1/);
  assert.doesNotMatch(output, /newest 1,000|more than/);
});

test("only truncated queries get a lower bound and a re-run warning", () => {
  const failures = Array.from({ length: 1000 }, (_, i) => run(i + 1, "failure"));
  assert.match(windowReport(failures), /failed: 1000 \(100\.0%\)/);
  const exact = windowReport([run(0, "success"), ...failures]);
  assert.match(exact, /Runs in the window: 1001, failed: 1000 \(99\.9%\)/);
  const capped = windowReport(
    [
      run(0, "success", { run_attempt: 2 }),
      ...failures,
      run(1001, "failure"),
      run(1002, "success", { run_attempt: 2 }),
    ],
    { 0: "failure" },
  );
  assert.match(capped, /Runs in the window: 1003, failed: more than 1000/);
  assert.match(capped, /likely flaky, newest 1,000 runs only.*runs\/0\/attempts\/1/);
});
