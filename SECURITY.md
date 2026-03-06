# Security Policy

## Supported Versions

This repository is currently in Beta. Security fixes are applied on the latest
mainline state rather than maintained release branches.

| Version | Supported |
| --- | --- |
| Latest (`main`) | Yes |
| Older snapshots/forks | No |

## Reporting a Vulnerability

If you discover a security issue, please do **not** open a public issue first.

Please report privately with:

1. Vulnerability type and affected component
2. Reproduction steps / proof of concept
3. Impact assessment
4. Suggested mitigation (if available)

Preferred channels:

- GitHub private security advisory (if enabled)
- Or contact repository maintainers directly

You can also open an issue with minimal details and request private follow-up
if no private channel is available.

## Response Expectations

- Initial triage acknowledgement: within 72 hours
- Severity assessment and action plan: as soon as reproducible
- Public disclosure timing: coordinated after mitigation is available

## Scope Notes

Given current project scope (open-source showcase), most risk concentrates on:

- Authentication/session handling
- Prompt injection and model output handling
- File upload and asset parsing pipeline
- Dependency vulnerabilities in frontend/backend toolchain
