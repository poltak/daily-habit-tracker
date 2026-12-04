# Agent review of pull requests

The "Agent review" workflow of CI gives each pull request to two models,
Claude Code and Codex. Each one reports rule violations that no lint
rule or test can check. An example is a doc's content that the change made no longer valid.
The script also reports, with no model, each new document in `docs/agents/`,
each change to `lint.project.json` and `docs/agents/project/reversals.md`
(rule `decision-change`), and each added plan line in `docs/agents/` (rule
`plan-in-docs`).
[`scripts/agent-review.ts`](../../scripts/agent-review.ts) describes each
step.

The review skips files that `.gitattributes` marks with `linguist-generated`.
To mark a file or a path pattern, add `<path> linguist-generated` there.
The models get the generated paths, and the verdict deletes their findings
and notes, except a secret or personal data. A generated file can hold
those too. The summary gives the count. A finding about their existence or
production must name a non-generated file, such as the generator config.

- The general rules are in
  [`.agents/review/prompt.md`](../../.agents/review/prompt.md), which comes
  from the template. When a script, a test, or lint can check a part of a
  rule, it checks that part, and the rule in `prompt.md` keeps only the part
  that needs judgment.
- A project adds its own rules in `.agents/review/project-rules.md`. The
  project owns this file, and a sync never changes it. Without the file, the
  review uses only the general rules.

In `.agents/review/project-rules.md`, give each rule a heading such as
`### release-note`. Start its body with `Resolution: fix-required` or
`Resolution: maintainer-approval`. A missing or invalid policy requires a fix.
A project rule cannot replace a general rule with the same name.
Below the policy, say what to report, and give one example, as the rules in `prompt.md` do. The model gets the file from its
first `###` heading to its end. The review deletes a finding whose rule
is in neither file. For example:

```md
### release-note

Resolution: fix-required

The pull request changes text that a user sees, and its description has no
line that starts with "Release note:". Quote the changed text.
```

The rules `decision-change`, `new-document`, and `comment-restates-code` permit
maintainer approval. All other general rules require a fix. The script reads
the policy from the rules, not from model output. Findings that require a fix
have no acceptance checkbox. A later review reopens an earlier acceptance
when the rule no longer permits it. Nonblocking notes can still be accepted.

The check works as follows:

- The models report two kinds of issue. A rule violation breaks a rule. Its
  ID is such as `F3`, and it fails the check while it is open. An other
  issue is a problem that no rule covers, such as a likely bug. Its ID is
  such as `N2`, and it does not fail the check. Each model gives up to three
  other issues in a review. The ID of an issue does not change in later
  reviews. The job deletes each issue whose quote is not in the file that it
  names.
- The first review posts the master comment of the pull request. The master
  comment shows each issue under "Open issues" or "Addressed issues", and it
  stores the issues for the next review. It also has a table of the reviews,
  and the input and output tokens that each model used in the newest review.
  For Claude, it also gives the turns and the cost at API prices. Codex
  gives no cost.
- Each later review gives the open issues of the master comment to the
  models, which say for each one if it is addressed. The models also get what
  a maintainer wrote about the issue: a reply to its line comment, or a comment
  on the pull request that names its ID. Only comments from persons in
  `TEMPLATE_MAINTAINERS` count, as with checkboxes.
  GitHub's author association does not grant this authority.
  Replies help the models locate and verify fixes or incorrect findings.
  They cannot approve a violation, even for a rule that permits approval.
  Code comments can explain why a finding is incorrect, but cannot grant an
  exception. An issue is addressed when its quote is not in its file now, or
  when each model that answered says so. An issue that a model reports again stays open. An
  addressed issue that a model reports again is open again. The review edits
  the master comment. Under each issue that the models checked, the master
  comment
  shows the status that each model gave, with the reason of the model, so a
  person sees where the models disagree. The summary does not repeat them.
- Each later review also posts a summary comment, so GitHub sends a
  notification. The summary gives the result of the check. It lists the
  issues that the review addressed, the new issues, the issues that are open
  again, and the issues where the models disagree. Each issue links to its
  entry in the master comment. The review hides the summary of the review
  before it as outdated. If GitHub refuses that to the token of the workflow,
  the job logs a warning.
- A maintainer accepts a finding only when its rule permits approval, with
  its checkbox in the master comment or in its line comment. The next review
  moves the issue to the addressed issues, and each later review keeps it accepted. To take the
  acceptance back, a maintainer clears the box, and the next review opens the
  issue again. GitHub keeps each version of a comment with the person who
  made it. So the review counts only a box that a person in
  `TEMPLATE_MAINTAINERS` checked or cleared after the newest edit of the
  review. An issue that is fixed is addressed, also when a maintainer
  accepted it. A box changes the check at the next review. To pass the
  check now, a maintainer adds the label, which reads the boxes with no model
  run.
- The master comment also stores the newest commit that each model read.
  When the pull request only adds commits after it, the models look for new
  problems only in those commits, and the summary links to them. The models
  can read the earlier changes when a rule needs them. When a model fails,
  the next review starts again from the newest commit that each model read.
  Each change gets a new review after a rebase, a force push, or a change in
  `.agents/review/`. A merge of the base branch also gets a full review when
  its commits change `docs/agents/`, `.agents/review/`, or a file of the pull
  request, or when the merge has conflicts. After other merges, the models
  diff from a commit that merges the new base into the commit that they
  read. So they do not read the commits of the base branch.
- Each new issue on lines that the pull request adds also gets a comment on
  those lines, in a review of the type "Comment". The line comment links to
  the issue in the master comment, and the master comment links to the line
  comment. The review does not request changes, because the check already
  fails. An issue on other lines is only in the master comment. When a later
  review verifies a fix, it removes the acceptance box from the line comment
  and adds the reason. Only accepted issues have checked boxes. A person
  can resolve the conversation, and a merge does not wait for it. GitHub
  sends the lines around a line comment by email, so an issue in a file with a `secret` or
  `private-data` rule violation gets no line comment.
- The rules `secret` and `private-data` look at each commit, not only at the
  diff, because a value that a later commit deletes stays on GitHub. The
  quote of their rule violation can be in any commit. GitHub can send a
  comment by email, so the comments show no quote from a file that has such
  a rule violation.
- The models get the title and the description of the pull request, and they
  can read its commit messages, so a rule can ask for a reason there. An edit
  of the title or the description does not start a review, so the models
  read the new text at the next push.
- The job fails while a rule violation is open, and when a configured model
  fails. A maintainer accepts a finding with its checkbox. Adding
  `agent-review-accepted` makes the verdict read the boxes now, with no model
  run. Only findings whose boxes a maintainer checked are accepted, and the
  others stay open. The run removes the label, so a maintainer can add it
  again after more box changes. The next review saves the acceptances.
  Findings that require a fix and failed review jobs still fail the check.
  Any person can add the label, because only the boxes of maintainers count.
  A review without stored issue details must run again before the label can
  read the boxes.
- `pnpm run review:approve [--pr <number>] <IDs>` checks the boxes of those
  findings with the login of `gh`, and adds the label. It refuses an ID that
  is unknown, fixed, or requires a fix. It also refuses a review that has not
  finished for the head, and a login that is not in `TEMPLATE_MAINTAINERS`.
  It writes nothing when it refuses an ID.
- A pull request with a comment of a review from before the master comment
  gets a master comment at its next review. That review takes the open
  findings of the newest old comment, and gives them the IDs `F1` and up. A
  box that a maintainer checked in the old comment after its review does not
  count.
- Each pull request gets the review, also one that a maintainer opened. A
  draft gets its review when its author marks it as ready. A dependency update
  from Renovate or Dependabot gets no review.
- The models, their versions, and their effort are in `env` at the top of
  `.github/workflows/agent-review.yml`.
- Each model runs on the subscription of a person, and not on an API key. The
  reviews count against the usage limits of that subscription.
- A model without its secret does not run. With no secret, the workflow reviews nothing and passes.
- A repository that does not use the review sets the repository variable
  `AGENT_REVIEW` to `off`, with
  `gh variable set AGENT_REVIEW --body off`. Then no job of the workflow
  starts, and the pull request gets no "Agent review" check. Without the
  variable, each job runs and bills at least one minute, also with no secret.

## Local review

Each push to a pull request that is ready for review bills minutes on GitHub.
`pnpm run review:local` runs the same review on your machine for the current
branch, so that you or an agent can fix findings before the pull request is
ready. It posts nothing to GitHub. CI stays the final check, and `pr:ship`
can [sign off](#sign-off-of-a-local-review) a pass.

The command:

1. Stops with code 2 when the working tree has changes, because the review
   reads the committed head. Commit first.
2. Finds the open pull request of the branch with the REST API of GitHub. When
   there is none, it uses `main` as the base and the subject of the last
   commit as the title. It cannot check the rules about the description until
   the pull request exists.
3. Fetches the base branch, and runs Claude Code and Codex at the same time.
   They get the prompt and the schema of CI, and the models and the efforts
   of the `env:` block in `.github/workflows/agent-review.yml`. The scripts
   that judge the answers are the scripts of CI.
4. Prints each open finding and each open note, and each issue that this run
   marked as fixed.

The models use your own logins of Claude Code and Codex, and not the secrets
of CI. Codex runs in your Codex home, with `--ignore-user-config`, so that
your `config.toml` does not change the review. The command does not copy your
login to another Codex home, because a refresh there would stop the refresh
token of your own login.

The command keeps the open issues and the commit that each model read in
`agent-review-local/<branch>.json` in the Git directory of the checkout, with
`/` in the branch name replaced by `__`. The second run gives the open issues
to the models and reviews only the commits after the first run, as the master
comment does in CI.

The first run reads each change, and later runs read only the new commits and
check the open findings, as CI does after its first review. A new merge base
has the same rules as in CI.
`pnpm run review:local --full` reads each change again, for a second read when
a person wants one. Any other argument stops the command with code 2.

| Exit code | Meaning                                                        |
| --------- | -------------------------------------------------------------- |
| 0         | No finding is open, and no model failed. Notes do not fail.    |
| 1         | At least one finding is open.                                  |
| 2         | A model failed, the tree has changes, or a setting is missing. |

The local review differs from CI in two ways:

- The versions of your Claude Code and Codex can differ from the versions that
  the workflow pins.
- Your global instructions can still load, such as `$CODEX_HOME/AGENTS.md` for
  Codex and the user instructions of Claude Code, and they can change a
  result.

## Sign-off of a local review

When `review:local` passed at the head with an open pull request,
`pnpm run pr:ship` posts a comment with the `gh` login before its push. So
does `pnpm run pr:push`, which pushes a new head to a ready pull request with
no remote evidence. The comment is
`<!-- agent-review-local-pass head=<HEAD> base=<merge base> text=<hash> -->`.
The hash is of the title and the description that the review read. There is
no comment when the review ran before the pull request existed, or when the
title or the description changed after it.

The plan of the workflow skips the models for the newest such comment when:

- A login in `TEMPLATE_MAINTAINERS` posted it, and nobody edited it.
- Its head, merge base, and hash match the event.
- The master comment has no open finding of a model. The local review does
  not read the master comment.

Then the verdict runs only the checks of the scripts (`new-document`,
`decision-change`, `plan-in-docs`), and passes when none is open. The
master comment shows "Local review" as the model, and it stores the head as
the commit that each model read.

Only `pr:ship`, `pr:push`, and the Swamp workflow `pr-ship` post the comment.
Never post it by hand.

## Settings that the review needs

The review of a repository needs these settings on GitHub. A new repository
has none of them, so its pull requests get no review. Only a person with admin
access to the repository can make them. The commands use `R=<owner>/<repo>`.

- **The secret `CLAUDE_CODE_OAUTH_TOKEN`.**
  [The Claude Code secret](#the-claude-code-secret) tells how to get it. One
  token can serve more than one repository. Then the reviews of each
  repository count against the limits of the same subscription.
- **The secrets `CODEX_AUTH_JSON` and `CODEX_AUTH_WRITE_TOKEN`.**
  [The Codex secrets](#the-codex-secrets) tells how to get them. Each
  repository needs a Codex login of its own. The job of a repository refreshes
  its copy of the login, and the refresh token of each other copy then stops
  working.
- **The variable `TEMPLATE_MAINTAINERS` and the label
  `agent-review-accepted`.** The
  [template-owned check](setup.md#files-that-come-from-the-template) uses the
  same variable. Without it, no person can accept a finding.

  ```sh
  gh variable set TEMPLATE_MAINTAINERS --repo $R --body "<login>,<login>"
  gh label create agent-review-accepted --repo $R --color 0e8a16 \
    --description "Makes the agent review read the checkboxes of its findings again"
  ```

- **A ruleset that requires the "Agent review" check on `main`.** Without it,
  a failed review does not stop a merge. On the GitHub Free plan, a private
  repository cannot require a check. The template's ruleset also requires "CI
  passed" and "Template-owned files". This command makes the same ruleset:

  ```sh
  gh api --method POST repos/$R/rulesets --input - <<'EOF'
  {
    "name": "Protect main",
    "target": "branch",
    "enforcement": "active",
    "conditions": {
      "ref_name": { "include": ["~DEFAULT_BRANCH"], "exclude": [] }
    },
    "rules": [
      { "type": "deletion" },
      { "type": "non_fast_forward" },
      {
        "type": "pull_request",
        "parameters": {
          "allowed_merge_methods": ["merge"],
          "dismiss_stale_reviews_on_push": true,
          "require_code_owner_review": false,
          "require_last_push_approval": false,
          "required_approving_review_count": 0,
          "required_review_thread_resolution": false
        }
      },
      {
        "type": "required_status_checks",
        "parameters": {
          "strict_required_status_checks_policy": true,
          "do_not_enforce_on_create": false,
          "required_status_checks": [
            { "context": "CI passed", "integration_id": 15368 },
            { "context": "Template-owned files", "integration_id": 15368 },
            { "context": "Agent review", "integration_id": 15368 }
          ]
        }
      }
    ]
  }
  EOF
  ```

  `15368` is the ID of the GitHub Actions app, so only a job of a workflow can
  give the result of these checks. A repository that already has a ruleset
  for `main` needs the checks in that ruleset, which a person adds on GitHub.

- **No variable `AGENT_REVIEW` with the value `off`.** While the variable is
  `off`, no job starts. Without the secrets, each job starts, bills at least
  one minute, and reviews nothing. So the variable stays until the secrets
  exist:

  ```sh
  gh variable delete AGENT_REVIEW --repo $R
  ```

`gh secret list --repo $R` shows the secrets. The first review of a pull
request that is ready shows if the settings work. Its master comment lists
each model with its result. A model that failed shows its error there, and
the job log has the full output.

## The Claude Code secret

Run `claude setup-token`, and sign in with a Claude Pro or Max account. It
shows a token that starts with `sk-ant-oat01-`. Save it, and paste the token
when `gh` asks for the value:

```sh
gh secret set CLAUDE_CODE_OAUTH_TOKEN --repo <owner>/<repo>
```

## The Codex secrets

Codex keeps its login in a file, `auth.json`. When the login is about 8 days
old, Codex refreshes it during a run, and the old refresh token then stops
working. So the workflow saves the new file in the secret after each run, and
one Codex job runs at a time in the repository.

Make a separate login for CI. Do not copy your own `~/.codex/auth.json`. When
CI refreshes the copy, the login on your computer stops working.

```sh
mkdir -m 700 /tmp/codex-ci
printf 'cli_auth_credentials_store = "file"\n' > /tmp/codex-ci/config.toml
CODEX_HOME=/tmp/codex-ci codex login
jq '{auth_mode, has_refresh_token: (.tokens.refresh_token != null)}' \
  /tmp/codex-ci/auth.json
```

Sign in with a ChatGPT account that has Codex. The last command must show
`"auth_mode": "chatgpt"` and `"has_refresh_token": true`. Then save the file,
and delete the folder:

```sh
gh secret set CODEX_AUTH_JSON --repo <owner>/<repo> < /tmp/codex-ci/auth.json
rm -rf /tmp/codex-ci
```

The token of a workflow cannot write a secret, so the workflow needs a
personal access token to save the refreshed login:

1. Open https://github.com/settings/personal-access-tokens/new.
2. Set the resource owner to the owner of the repository, and "Repository
   access" to this repository only.
3. Under "Repository permissions", set "Secrets" to "Read and write".
4. Set an expiry, such as one year, and renew the token before that date.
5. Run `gh secret set CODEX_AUTH_WRITE_TOKEN --repo <owner>/<repo>`, and paste
   the token. If GitHub says that the organization must approve the token, an
   owner approves it under "Personal access tokens" in the settings of the
   organization.

When Codex refreshes the login and the job cannot save it, the job fails, and
`CODEX_AUTH_JSON` then has a login that does not work. Make a new login with
the steps above.
