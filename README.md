# abnormalhq/.github

Organization-wide defaults for [abnormalhq](https://github.com/abnormalhq).

| Path                                                                         | What it does                                                                                            |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| [`profile/README.md`](profile/README.md)                                     | The organization's profile page on GitHub (shown only while this repository is public).                 |
| [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md)                                   | The Contributor Covenant 2.1, and where to report a breach of it.                                       |
| [`CONTRIBUTING.md`](CONTRIBUTING.md)                                         | How to propose a change: branches, checks, Conventional Commits.                                        |
| [`SECURITY.md`](SECURITY.md)                                                 | How to report a vulnerability privately.                                                                |
| [`SUPPORT.md`](SUPPORT.md)                                                   | Where to get help with a mailbox, an order or the service.                                              |
| [`ISSUE_TEMPLATE/`](ISSUE_TEMPLATE)                                          | Default issue forms (bug report, feature request) and the links shown when an issue is opened.          |
| [`pull_request_template.md`](pull_request_template.md)                       | The default pull request description.                                                                   |
| [`.github/workflows/pr-title.yml`](.github/workflows/pr-title.yml)           | Reusable: checks a pull request title with the calling repository's commitlint config.                  |
| [`.github/workflows/deploy-worker.yml`](.github/workflows/deploy-worker.yml) | Reusable: deploys a site's Worker once CI has passed for main's latest commit (abnormalhq, status, ui). |
| [`scripts/ci-status.mjs`](scripts/ci-status.mjs)                             | Prints every repository's CI state as Markdown: red workflows on main, failures, re-runs that hid them. |

The two workflows are called from each repository's own workflow (`uses: abnormalhq/.github/.github/workflows/<file>@main`), which keeps its trigger; their headers show how. A change to them reaches every caller on its next run, so try one on a single repository first.

`node scripts/ci-status.mjs` (Node.js 22 or later and a signed-in `gh` that can read the repositories) answers "is anything red, and what keeps failing" for the whole organization in one page; `--days=7` narrows the window and repository names narrow the list. It takes a few minutes, since it reads every repository's runs. A run that failed and then passed on a re-run shows green in GitHub's list but is listed here, since it is the clearest sign of a flaky test. GitHub returns at most 1,000 runs per query: in a busier window the re-run list covers the newest 1,000 runs only and the failure count is shown as a lower bound, so narrow `--days` for a complete picture. Without repository names it first lists the organization's repositories (`orgs/<org>/repos`); where that endpoint is refused (the cloud sessions' GitHub proxy refuses it), name the repositories instead, which needs only read access to their Actions.

GitHub uses a file here only for a repository that has no file of the same kind of its own (in its root, `docs/` or `.github/`). A repository that needs something different adds its own copy, which replaces this one for that repository only; issue templates are replaced as a whole folder, not form by form.

## License

The files in this repository are under the [MIT License](LICENSE). GitHub does not carry a license over to other repositories the way it does the files above, so each repository states its own.
