---
name: linear-dev-flow
description: Take an SMA Linear issue from start to a review-ready pull request — read and validate the issue, create the branch or worktree, implement against acceptance criteria, verify, open the PR, and keep Linear status truthful. Use when starting development from an issue, resuming one, handling a blocker, or reporting that work is ready for review.
---

# Linear Development Flow

Linear is the source of intent and delivery state; GitHub is the source of code, review and CI
evidence. Keep both truthful and quiet.

## 1. Establish the Work Item

- Require an `SMA-*` issue before changing code. Exceptions: typo-level docs fixes and work the
  user explicitly asks to do without an issue.
- Confirm with `whoami` on the `linear-smartbet` MCP server that you are in the `smart-bet` workspace, then read the issue
  with `get_issue` and its discussion with `list_comments`.
- Check it has the sections of its template (`linear-issue-authoring` → `references/templates.md`).
  If acceptance criteria or verification are missing, normalize it with `linear-issue-authoring`
  first, or ask. Do not invent requirements.
- Implement from a `type:task`, `type:bug` or `type:chore` issue. A `type:feature` is split into
  tasks first.
- Check the ADR impact before writing code. Compare the plan with docs/adr/TEMPLATE.md, "When an
  ADR is required", and with every binding ADR in `docs/adr/` (read an amended ADR with its
  amendments). An ADR is needed when the plan does something on that list, adds a tool for a
  concern ADR-002 does not cover, or changes or contradicts what a binding ADR says, even in a bug
  fix. Then it is written before the code or in the same PR: a new ADR (Proposed), or one that
  amends the existing ADR. An Accepted ADR is never edited; a Proposed one may be edited in place
  (TEMPLATE.md, "Status and lifecycle"). Ask the user first when an ADR is needed or the issue's
  `Decisions / ADR impact` section disagrees with what you find; when the section is missing and
  the answer is "None", say so in the summary below and go on.
- Summarize the objective, criteria, ADR impact and blockers back to the user before editing.

## 2. Start

- Branch from fresh `origin/main` **without tracking it**:
  `git fetch origin && git switch --no-track -c {type}/sma-{n}-{slug} origin/main`.
  For parallel work use a worktree under `.worktrees/`:
  `git worktree add --no-track .worktrees/sma-{n} -b {type}/sma-{n}-{slug} origin/main`.
  Why: a branch created from `origin/main` tracks it by default, so a plain `git push` would push
  to `main`. Without branch protection nothing stops that.
- The first push sets the branch's own upstream: `git push -u origin HEAD`. Never push without a
  configured upstream of the same name, and never push to `main`.
- Move the issue to `In Progress` and assign it to the current user if unassigned.

## 3. Implement

- Work against the acceptance criteria. Write the test that proves a criterion before or alongside
  the code.
- Keep the change atomic. If unrelated problems appear, note them as follow-up issues instead of
  fixing them in this branch.
- Keep the PR within 40 changed files (AGENTS.md, "Safe Delivery"): run `pnpm check:pr-size`
  after each commit, since it counts committed changes only. If the work will not fit, stop at a
  point that builds and passes, propose the split to the user, and move the rest to a new issue.
  Never decide on an exception yourself: only a person approves one. Add the `size-exception`
  label only after asking the user for this PR (say how many files and why the work cannot be
  split) and getting an explicit yes; never infer it from an earlier approval.
- Read the nearest `AGENTS.md` before editing each area.

## 4. Verify

Run the smallest checks that prove each criterion, then the local gate `pnpm check`, plus
`pnpm test:integration`, `pnpm build` or `pnpm test:e2e` when the change can affect them. Record
exactly what ran and its result. Failing or skipped checks are reported as such.

Independent review, before opening a PR and before pushing a non-trivial update to it, for any
change outside `docs/` (agent instructions and skills count):

- Run the `code-reviewer` subagent on the whole diff as a new subagent, not a fork, so it starts
  without your context. Give it the issue's goal, acceptance criteria and the draft PR
  description, not your own reasoning.
- Fix every `blocker`. Fix every `should-fix`, or say in the PR why it is not fixed. Re-run the
  checks, then the reviewer once more. If blockers remain after the second round, stop and ask
  the user.
- When a review finding is a kind of mistake that recurs (also found on an earlier PR), or that
  `code-reviewer` missed and a person or bot caught, prevent the repeat in the same PR: a checker
  or lint rule when it can be decided mechanically, else a Library Rule for a library surprise,
  else a short bullet in `.claude/agents/code-reviewer.md` that names the kind of mistake, not
  this instance. If a checker would not fit this PR, add the bullet now and open a follow-up
  issue for the checker.

Further required reviews before the PR is marked ready:

- Changes to `packages/analytics`, ingestion or provider adapters, or AI tools and prompts: run the
  `analytics-reviewer` subagent and fix its blockers.
- New dependencies, new modules or cross-module imports: run the `adr-validator` subagent. It and
  `code-reviewer`'s ADR check are the backstop for the ADR check in step 1, not a replacement.

## 5. Open the PR

- Title `type(scope): description`; body from `.github/pull_request_template.md` with
  `Linear: SMA-{n}`.
- `gh pr create --assignee @me`. Draft while incomplete.
- Move the issue to `In Review` when the PR is ready for review.
- Run the `check-pr` skill until checks are terminal and review comments are handled.
- Never merge, never enable auto-merge.

## 6. Comment Only on Events

Comment on the issue only for a meaningful event: ready for review (with PR link and evidence),
a scope or design change, a blocker appearing or resolved, or completion. One concise comment per
event; no progress chatter.

When a deliverable includes a file for reviewers, keep the summary and findings in the issue
description and attach the file in the relevant issue comment. Via `linear-smartbet`, call
`prepare_file_upload`, PUT the raw bytes to the returned URL with the returned headers, and
include the returned Markdown in `save_comment`. Use `list_comments` to verify the filename in
the saved comment's `attachments`.

Format:

```markdown
**Status:** …
**Evidence:** PR #…, checks run …
**Next:** who does what
```

## 7. Done

`Done` is set when the PR is merged (GitHub integration or the merger). If the issue's acceptance
criteria are only partly met by the merge, say what remains and open a follow-up.

## Output

Report: issue, branch, PR URL, verification evidence, Linear status, next owner.
