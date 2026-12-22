# abnormalhq/.github

Organization-wide defaults for [abnormalhq](https://github.com/abnormalhq).

| Path                                                                                   | What it does                                                                                            |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| [`profile/README.md`](profile/README.md)                                               | The organization's profile page on GitHub (shown only while this repository is public).                 |
| [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md)                                             | The Contributor Covenant 2.1, and where to report a breach of it.                                       |
| [`CONTRIBUTING.md`](CONTRIBUTING.md)                                                   | How to propose a change: branches, checks, Conventional Commits.                                        |
| [`SECURITY.md`](SECURITY.md)                                                           | How to report a vulnerability privately.                                                                |
| [`SUPPORT.md`](SUPPORT.md)                                                             | Where to get help with a mailbox, an order or the service.                                              |
| [`.github/ISSUE_TEMPLATE/`](.github/ISSUE_TEMPLATE)                                    | Default issue forms (bug report, feature request) and the links shown when an issue is opened.          |
| [`pull_request_template.md`](pull_request_template.md)                                 | The default pull request description.                                                                   |
| [`.github/workflows/pr-title.yml`](.github/workflows/pr-title.yml)                     | Reusable: checks a pull request title with the calling repository's commitlint config.                  |
| [`.github/workflows/deploy-worker.yml`](.github/workflows/deploy-worker.yml)           | Reusable: deploys a site's Worker once CI has passed for main's latest commit (abnormalhq, status, ui). |
| [`.github/workflows/vulnerability-scan.yml`](.github/workflows/vulnerability-scan.yml) | Reusable: compares a repository's lockfiles with the OSV database and fails on a known vulnerability.   |
| [`scripts/ci-status.mjs`](scripts/ci-status.mjs)                                       | Prints every repository's CI state as Markdown: red workflows on main, failures, re-runs that hid them. |

The three workflows are called from each repository's own workflow (`uses: abnormalhq/.github/.github/workflows/<file>@main`), which keeps its trigger; their headers show how. A change to them reaches every caller on its next run, so try one on a single repository first.

`node scripts/ci-status.mjs` prints every repository's CI state on one page; [scripts/README.md](scripts/README.md) covers its
options and limits.

GitHub uses a file here only for a repository that has no file of the same kind of its own (in its root, `docs/` or `.github/`). Repositories with their own valid issue template or configuration in `.github/ISSUE_TEMPLATE` replace the entire set of default forms and contact links.

## License

The files in this repository are under the [MIT License](LICENSE). GitHub does not carry a license over to other repositories the way it does the files above, so each repository states its own.
