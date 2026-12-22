# Security

AccentForge runs on your Mac. The engine listens on `127.0.0.1` only, on a random port, and every
request needs a token created for that session. Recordings stay in
`~/Library/Application Support/AccentForge`; the Anthropic API key is stored in the macOS Keychain
and is never written to disk or to logs.

## Reporting a vulnerability

Please do not open a public issue. Use **Security → Report a vulnerability** on this repository
(GitHub private vulnerability reporting). Describe what you found and how to reproduce it; you
will get a reply there.
