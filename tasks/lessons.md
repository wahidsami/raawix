# Project Lessons & Rules

## Gemini Resilience & Vision Layer (Phase 7B.5)
- **Do not leak raw errors or thought parts:** Provider diagnostics must remain sanitized with zero secrets, auth headers, base64 data, or raw model thoughts.
- **Budget and Circuit Breaking:** When external AI APIs throttle with HTTP 429 (Rate Limit / Quota Exceeded), immediately halt further outbound requests for the current scan rather than hammering the endpoint with futile calls.
- **Layer 2 to Layer 3 Reuse:** Avoid duplicate Gemini calls. If Layer 2 already generated an element description with verified identity, provenance, and medium confidence, reuse it in Layer 3 `labelOverrides` instead of calling Gemini again.
- **Operational Boundaries:** Never execute live scans, outbound API calls, or remote deployments unless explicitly authorized with a fresh token/instruction.

## Dropdown & Form Control Navigation (Mission 05.8)
- **Native Select vs Operating System Menus:** In desktop browsers, opening a native `<select>` hands over rendering to the OS popup surface. The web DOM does not receive intermediate option focus events. Therefore, dropdown accessibility managers must track keyboard exploration (`ArrowDown`, `ArrowUp`, `Home`, `End`) and candidate options without calling `e.preventDefault()`, allowing native selection to proceed unhindered while keeping screen-reader self-voicing synchronized.
- **Candidate Index Tracking:** When observing intermediate arrow keystrokes on native `<select>`, always compare `select.selectedIndex` to the `initialSelectedIndex` captured at keydown start rather than the current candidate index, preventing stale value comparisons from resetting candidate state back to committed index.
