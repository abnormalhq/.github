import assert from "node:assert/strict";
import test from "node:test";
import { main } from "./ci-status.mjs";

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
