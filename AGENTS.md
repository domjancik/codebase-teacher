# Public repository rules

Treat every commit, branch, tag, issue, pull request, workflow log and release as public. Apply these rules to the entire tree and all history being published.

## Keep the core portable

- Keep organization integrations, identity mappings, infrastructure, deployment configuration and learning packs in separate private repositories. Use generic interfaces in this repository.
- Never publish employer or customer names, internal repository names, domains, ticket references, code snippets, architecture details, guide excerpts or real lesson data. Renaming a private example alone is insufficient. Write a new synthetic example.
- Use fictional teams, throwaway Git fixtures and example domains in tests. Do not copy local configs, transcripts, screenshots, audio, database files, logs or credentials into fixtures or documentation.
- Keep local data in ignored files. Never force-add ignored files. Keep private search terms outside the tracked tree.

## Before committing or pushing

1. Inspect the destination, staged paths and full staged diff. Stage individual files. Review generated files, media and metadata as well as source.
2. Review each outgoing commit, including messages, authors, deleted files and intermediate revisions. Check for private identifiers, absolute paths, secrets and organization-specific behavior. A clean final tree alone is insufficient.
3. Enable the supplied local guard with `git config --local core.hooksPath .githooks` on a fresh clone after reviewing the hook and checking for existing hooks. You can add private identifiers, one per line, in the file located by `git rev-parse --git-path private-terms`. Keep this file local. The guard supplements human review.
4. Run `npm test` and `npm run build` for application changes. Push only the reviewed refs to the intended destination.
5. If any content is ambiguous, stop publication and report the affected path or commit privately. Remove sensitive material from every unpublished revision before proceeding. Never bypass a failed guard.
