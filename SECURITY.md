# Security Policy

Thank you for helping keep **The Smart City** and its community safe.

## Supported Versions

| Version | Supported |
|---------|-----------|
| `main` (latest deployed at `thesmartcity.pages.dev`) | Yes |
| Older commits / forks | No |

## Reporting a Vulnerability

If you discover a security vulnerability (for example: XSS in building directory cards, malicious asset injection, leaked credentials, or unsafe dependency changes):

1. **Please do NOT open a public GitHub Issue.**
2. Report it privately using **[GitHub Private Vulnerability Reporting](https://github.com/danishansari-dev/the-smart-city/security/advisories/new)** on this repository.
3. Include:
   - A clear description of the issue and potential impact
   - Steps to reproduce or a proof-of-concept
   - The affected file/commit (e.g., `index.html`, `scripts/fetch_osm_tile.py`)
4. **Response timeline:** We aim to acknowledge reports within **72 hours** and share a fix or mitigation plan within **7 days**.

## Security Guidelines for Contributors

- Keep DOM rendering safe (`textContent` / `replaceChildren`, never untrusted `innerHTML`).
- Never commit API keys, tokens, cookies, or personal data.
- Keep `cybercity.glb` and future tile `.glb` files free of unexpected scripts or external tracking requests.
