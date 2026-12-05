# HirePros extension design

Use these two design references for extension work:

- [Beautiful UI](https://www.beautifului.dev/): the pixel-wave activity indicator
  and recommendation card pattern. The bot shares the dashboard's local
  LoadingState adaptation; see [attribution](../THIRD_PARTY_NOTICES.md).
- [UI SDK](https://ui-sdk.dev/): accessible interaction primitives. The workspace
  size control uses `@ui-sdk/core/toggle`, and the toolbar popup uses the React button.
  Bundle these locally; do not load scripts or styles from either site on user pages.

By default nothing floats on the page: the shortcut (or the toolbar action)
opens the workspace to compose a task, request bids, select a maker, run, and
review. The toolbar popup's **Pin assistant button** setting keeps the bot
visible in the bottom-right corner as a click launcher for users who prefer it.
Show controls for the current step only, while preserving privacy notices and
errors. Minimize without losing a running task. Expand to access the full
workspace, including the standalone image upload and description tools.
Changing size is a view preference, not permission to run an agent, share a
result, or modify a page.
