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
 *   the clearest sign of a flaky test. GitHub lists at most 1,000 runs per query, so in a busier window this part covers the
 *   newest 1,000 runs only, and says so; failure counts past 1,000 are shown as a lower bound.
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
function githubApi(path) {
  return JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));
}

/**
 * Every page of a runs listing, up to GitHub's 1,000-result limit; `capped` says when the listing had more than that, so a count
 * built from it is a lower bound.
 */
function allRuns(api, path) {
  const runs = [];
  let total = 0;
  for (let page = 1; page <= 10; page += 1) {
    const body = api(`${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`);
    total = body.total_count;
    runs.push(...body.workflow_runs);
    if (body.workflow_runs.length < 100) break;
  }
  return { runs, capped: total > runs.length };
}

/** The conclusions that make a run red; each is its own `status` filter in the API. */
const RED = ["failure", "timed_out", "startup_failure"];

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
  return RED.includes(conclusion);
}

/** A table cell: pipes escaped, and Dependabot's update jobs, which name every module they bump, cut to a readable length. */
function cell(text) {
  const value = String(text).replaceAll("|", "\\|");
  return value.length > 80 ? `${value.slice(0, 79)}…` : value;
}

function repoReport(api, org, repo, since) {
  const lines = [`## ${repo}`, ""];
  const window = `created=>=${since}`;
  const total = api(`repos/${org}/${repo}/actions/runs?${window}&per_page=1`).total_count;
  const listings = RED.map((status) => allRuns(api, `repos/${org}/${repo}/actions/runs?${window}&status=${status}`));
  const failed = listings.flatMap((listing) => listing.runs);
  const capped = listings.some((listing) => listing.capped);

  // Each active workflow's latest run on main; a workflow that never runs on main (pull requests only) has none.
  const workflows = [];
  for (let page = 1; ; page++) {
    const batch = api(`repos/${org}/${repo}/actions/workflows?per_page=100&page=${page}`).workflows;
    workflows.push(...batch.filter((w) => w.state === "active"));
    if (batch.length < 100) break;
  }
  const latest = [];
  const missing = [];
  for (const workflow of workflows) {
    const [run] = api(`repos/${org}/${repo}/actions/workflows/${workflow.id}/runs?branch=main&per_page=1`).workflow_runs;
    if (run) latest.push(run);
    else missing.push(cell(workflow.name ?? workflow.id));
  }
  const link = (run) => `[${cell(run.name)}](${run.html_url})`;
  const red = latest.filter((run) => run.status === "completed" && isRed(run.conclusion));
  const running = latest.filter((run) => run.status !== "completed");
  // Neither red nor green: cancelled, skipped, neutral, action_required, stale.
  const other = latest.filter((run) => run.status === "completed" && !isRed(run.conclusion) && run.conclusion !== "success");
  const state = [];
  if (red.length > 0) state.push(`**${red.length} red**: ${red.map(link).join(", ")}`);
  if (running.length > 0) state.push(`${running.length} still running: ${running.map(link).join(", ")}`);
  if (other.length > 0)
    state.push(`${other.length} ended otherwise: ${other.map((run) => `${link(run)} (${run.conclusion})`).join(", ")}`);
  if (latest.length === 0) state.push("no run data");
  else if (state.length === 0) state.push(`all ${latest.length} observed workflows green`);
  if (missing.length) state.push(`no main run (may be PR-only): ${missing.join(", ")}`);
  lines.push(
    `main: ${state.join("; ")}.`,
    "",
    capped
      ? `Runs in the window: ${total}, failed: more than ${failed.length} (GitHub lists 1,000 per query; narrow --days for exact counts).`
      : `Runs in the window: ${total}, failed: ${failed.length} (${total ? ((failed.length / total) * 100).toFixed(1) : "0.0"}%).`,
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

  // A whole workflow can be re-run after it passed, so only a run whose first attempt was red counts.
  const recent = allRuns(api, `repos/${org}/${repo}/actions/runs?${window}`);
  const rerun = recent.runs
    .filter((run) => run.run_attempt > 1 && run.conclusion === "success")
    .filter((run) => isRed(api(`repos/${org}/${repo}/actions/runs/${run.id}/attempts/1`).conclusion));
  if (rerun.length > 0) {
    lines.push(
      `Passed only on a re-run (likely flaky${recent.capped ? ", newest 1,000 runs only" : ""}): ${rerun
        .map((run) => `[${cell(run.name)} ${run.created_at.slice(0, 10)}](${run.html_url}/attempts/1)`)
        .join(", ")}.`,
      "",
    );
  }
  return { lines, red: red.length, unsettled: running.length + other.length, noData: latest.length === 0 || missing.length > 0 };
}

/** Every repository of the organization, page by page. */
function orgRepos(api, org) {
  const repos = [];
  for (let page = 1; ; page += 1) {
    const batch = api(`orgs/${org}/repos?per_page=100&type=all&page=${page}`);
    repos.push(...batch);
    if (batch.length < 100) return repos;
  }
}

export function main(argv = process.argv.slice(2), now = new Date(), api = githubApi) {
  const { days, org, repos } = parseArgs(argv);
  const names =
    repos.length > 0
      ? repos
      : orgRepos(api, org)
          .filter((repo) => !repo.archived)
          .map((repo) => repo.name)
          .sort();
  const since = new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
  const sections = names.map((repo) => repoReport(api, org, repo, since));
  const red = sections.reduce((sum, section) => sum + section.red, 0);
  const gaps = names.filter((_, i) => sections[i].noData);
  const summary = [];
  if (!sections.length) summary.push("No repositories to report.");
  if (red) summary.push(`**${red} ${red === 1 ? "workflow is" : "workflows are"} red on main.**`);
  if (sections.some((section) => section.unsettled))
    summary.push("Some latest runs are still running or ended otherwise.");
  if (gaps.length) summary.push(`Missing main run data for: ${gaps.join(", ")}.`);
  if (!summary.length) summary.push("Every workflow's latest run on main is green.");
  const header = [
    `# CI status, ${org}`,
    "",
    `${now.toISOString().slice(0, 16).replace("T", " ")} UTC, failures since ${since}. ${summary.join(" ")}`,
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
