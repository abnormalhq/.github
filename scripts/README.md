# scripts

## ci-status.mjs

`node scripts/ci-status.mjs` (Node.js 22 or later and a signed-in `gh` that can read the repositories) answers "is anything red, and what keeps failing" for the whole organization in one page; `--days=7` narrows the window and repository names narrow the list. It takes a few minutes, since it reads every repository's runs. A run that failed and then passed on a re-run shows green in GitHub's list but is listed here, since it is the clearest sign of a flaky test. GitHub returns at most 1,000 runs per query: in a busier window the re-run list covers the newest 1,000 runs only and the failure count is shown as a lower bound, so narrow `--days` for a complete picture. Without repository names it first lists the organization's repositories (`orgs/<org>/repos`); where that endpoint is refused (the cloud sessions' GitHub proxy refuses it), name the repositories instead, which needs only read access to their Actions.

A green organization summary requires a successful latest run on main for every active workflow in every reported repository. Workflows with no main run (including PR-only workflows) are listed separately as missing data. Run the offline report tests with `node --test scripts/ci-status.test.mjs`.

[CI status tests](../.github/workflows/ci-status.yml) runs these offline tests on Node.js 22 for pull requests targeting `main` and pushes to `main`. The tests use a local fixture and need no access to other repositories.
