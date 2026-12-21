# Security Policy

## Supported Versions

Security fixes are released for the latest minor version of CF Drop. Please update to the
[latest release](https://github.com/synapair/cfdrop/releases/latest) before reporting.

## Reporting a Vulnerability

Please **do not** report vulnerabilities in public issues, pull requests, or discussions.

Report them privately through GitHub instead:
[open a private security advisory](https://github.com/synapair/cfdrop/security/advisories/new).

Please include:

- The affected component (CLI, desktop app, web UI, Edge Worker, or SDK) and version (`cfdrop --version`)
- Steps to reproduce, or a proof of concept
- The impact you expect (for example, token leakage, password bypass, or access to another account's files)

Never include real Cloudflare API tokens, OAuth tokens, or Account IDs in a report.

## What to Expect

- We acknowledge reports within 7 days.
- We keep you updated while we investigate and fix the issue.
- We credit reporters in the release notes unless you ask us not to.

## Scope

In scope: the code in this repository, including the Worker that CF Drop deploys to your account.

Out of scope: vulnerabilities in Cloudflare's own platform (report those to
[Cloudflare](https://www.cloudflare.com/disclosure/)) and issues that require an already
compromised machine or Cloudflare account.
