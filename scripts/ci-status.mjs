#!/usr/bin/env node
/**
 * One page with the CI and deployment state of every abnormalhq repository, written as Markdown to stdout.
 *
 * GitHub shows Actions per repository only, and its failure mails arrive one run at a time, so "is anything red, and what keeps
 * failing" had no single answer. This asks the Actions API, through the GitHub CLI (`gh`, signed in with read access to the
 * repositories), for each repository and prints:
 *
 * - main: each workflow's latest run on main, red ones first, so a broken main or a failed deployment stands out;
 * - the last N days: failed runs per workflow, on main and on other branches (a failure on main is a flaky test or a broken
 *   deployment far more often than one on a pull request's branch, which is mostly work in progress);
 * - re-runs that passed: runs whose first attempt failed and a later one passed, which the run list shows as green and which are
 *   the clearest sign of a flaky test. GitHub lists at most 1,000 runs per query, so this part covers the newest 1,000 runs only.
 *
 * Usage: node scripts/ci-status.mjs [--days=30] [--org=abnormalhq] [repository...]
 * With no repositories it takes every repository of the organization that is not archived.
 */
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Reads `[--days=N] [--org=name] [repository...]`. */
export function parseArgs(args) {
  let days = 30;
  let org = "abnormalhq";
  const repos = [];
  for (const arg of args) {
    if (arg.startsWith("--days=")) {
      days = Number(arg.slice("--days=".length));
      if (!Number.isInteger(days) || days < 1 || days > 90) throw new Error(`--days takes 1 to 90: ${arg}`);
    } else if (arg.startsWith("--org=")) {
      org = arg.slice("--org=".length);
      if (!/^[A-Za-z0-9-]+$/.test(org)) throw new Error(`not an organization name: ${arg}`);
    } else if (/^[A-Za-z0-9._-]+$/.test(arg)) {
      repos.push(arg);
    } else {
      throw new Error(`usage: ci-status.mjs [--days=N] [--org=name] [repository...] (not understood: ${arg})`);
    }
  }
  return { days, org, repos };
}

/** GET through `gh api`, which carries the CLI's sign-in (and any proxy it is set up with). */
function api(path) {
  return JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));
}

/** Every page of a runs listing, up to GitHub's 1,000-result limit. */
function allRuns(path) {
  const runs = [];
  for (let page = 1; page <= 10; page += 1) {
    const body = api(`${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`);
    runs.push(...body.workflow_runs);
    if (body.workflow_runs.length < 100) break;
  }
  return runs;
}

/** The failed runs of a window grouped by workflow, split into main and other branches. */
export function summarizeFailures(runs) {
  const byWorkflow = new Map();
  for (const run of runs) {
    const entry = byWorkflow.get(run.name) ?? { main: 0, branches: 0, lastMain: null };
    if (run.head_branch === "main") {
      entry.main += 1;
      if (!entry.lastMain || run.created_at > entry.lastMain.created_at) entry.lastMain = run;
    } else {
      entry.branches += 1;
    }
    byWorkflow.set(run.name, entry);
  }
  return [...byWorkflow.entries()].sort(([, a], [, b]) => b.main - a.main || b.branches - a.branches);
}

/** Whether a run's latest attempt is red. */
export function isRed(conclusion) {
  return ["failure", "timed_out", "startup_failure"].includes(conclusion);
}

/** A table cell: pipes escaped, and Dependabot's update jobs, which name every module they bump, cut to a readable length. */
function cell(text) {
  const value = String(text).replaceAll("|", "\\|");
  return value.length > 80 ? `${value.slice(0, 79)}…` : value;
}

function repoReport(org, repo, since) {
  const lines = [`## ${repo}`, ""];
  const window = `created=>=${since}`;
  const total = api(`repos/${org}/${repo}/actions/runs?${window}&per_page=1`).total_count;
  const failed = allRuns(`repos/${org}/${repo}/actions/runs?${window}&status=failure`);

  // Each active workflow's latest run on main; a workflow that never runs on main (pull requests only) has none.
  const workflows = api(`repos/${org}/${repo}/actions/workflows?per_page=100`).workflows.filter((w) => w.state === "active");
  const latest = [];
  for (const workflow of workflows) {
    const [run] = api(`repos/${org}/${repo}/actions/workflows/${workflow.id}/runs?branch=main&per_page=1`).workflow_runs;
    if (run && run.status === "completed") latest.push(run);
  }
  latest.sort((a, b) => Number(isRed(b.conclusion)) - Number(isRed(a.conclusion)) || a.name.localeCompare(b.name));
  const red = latest.filter((run) => isRed(run.conclusion));
  lines.push(
    red.length === 0
      ? `main: all ${latest.length} workflows green.`
      : `main: **${red.length} red**: ${red.map((run) => `[${cell(run.name)}](${run.html_url})`).join(", ")}.`,
    "",
    `Last runs: ${total}, failed: ${failed.length} (${total ? ((failed.length / total) * 100).toFixed(1) : "0.0"}%).`,
    "",
  );

  const summary = summarizeFailures(failed);
  if (summary.length > 0) {
    lines.push("| Workflow | Failed on main | Failed on branches | Last failure on main |", "| --- | ---: | ---: | --- |");
    for (const [name, entry] of summary) {
      const last = entry.lastMain ? `[${entry.lastMain.created_at.slice(0, 10)}](${entry.lastMain.html_url})` : "";
      lines.push(`| ${cell(name)} | ${entry.main} | ${entry.branches} | ${last} |`);
    }
    lines.push("");
  }

  const rerun = allRuns(`repos/${org}/${repo}/actions/runs?${window}`).filter(
    (run) => run.run_attempt > 1 && run.conclusion === "success",
  );
  if (rerun.length > 0) {
    lines.push(
      `Passed only on a re-run (likely flaky): ${rerun
        .map((run) => `[${cell(run.name)} ${run.created_at.slice(0, 10)}](${run.html_url}/attempts/1)`)
        .join(", ")}.`,
      "",
    );
  }
  return { lines, red: red.length };
}

export function main(argv = process.argv.slice(2), now = new Date()) {
  const { days, org, repos } = parseArgs(argv);
  const names =
    repos.length > 0
      ? repos
      : api(`orgs/${org}/repos?per_page=100&type=all`)
          .filter((repo) => !repo.archived)
          .map((repo) => repo.name)
          .sort();
  const since = new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
  const sections = names.map((repo) => repoReport(org, repo, since));
  const red = sections.reduce((sum, section) => sum + section.red, 0);
  const header = [
    `# CI status, ${org}`,
    "",
    `${now.toISOString().slice(0, 16).replace("T", " ")} UTC, failures since ${since}. ` +
      (red === 0 ? "Every workflow's latest run on main is green." : `**${red} workflows are red on main.**`),
    "",
  ];
  return [...header, ...sections.flatMap((section) => section.lines)].join("\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.stdout.write(`${main()}\n`);
  } catch (error) {
    console.error(`ci-status: ${error.message}`);
    process.exitCode = 1;
  }
}
