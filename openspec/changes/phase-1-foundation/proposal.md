# Foundation and guardrails

## Why
Most of bDownloader will be written by several agents at once. The checks that keep that work honest have to exist before the first feature does. The riskiest technical assumptions also need proof before we build on them.

## What changes
- A Blood workspace whose packages have limited host access
- One command, `./scripts/verify`, that runs every check, and a Docker image to run it in
- A trace check that ties each spec scenario to a Gherkin scenario
- A Jev check that each step's code does what the step says
- Git hooks, a secret scan and one small CI workflow
- The privacy rules, and the gate that every outbound request passes through
- Spikes for TLS fallback, libcurl, the native UI in Docker, and plugin isolation

## Capabilities
### New capabilities
- `dev-workflow`: checks, hooks, containers and CI
- `step-conformance`: Jev's check of steps against their code
- `privacy`: consent, and control of outbound requests

## Out of scope
- Any downloading. Phase 2 starts that.
- Publishing releases
- Tests on Windows, which Haemoglobin does not support

## Impact
Every later phase depends on this one.
