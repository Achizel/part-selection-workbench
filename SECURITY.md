# Security status

This is an experimental loopback-only development server, not a hosted service. Do not bind it to a public interface, deploy it on a shared server, or put private artwork in a public report.

The app checks Host, Origin, request tokens, identifiers, and input sizes. These checks have not had an independent security audit. A local token is not user authentication.

Exported ZIP files contain images and operation history. `sessions/` is local working data. Neither should be committed or posted without inspection.

Use the repository's **Security > Report a vulnerability** option when available. If that option is unavailable, open an Issue requesting a private contact channel without including exploit details. Do not publish sensitive vulnerability details, credentials, or private images as an ordinary Issue. This early project does not promise a response deadline.
