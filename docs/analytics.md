# OpenCoaster browser analytics

The [game](../src/main.ts) and [trailer](../src/trailer.ts) send anonymous events to PostHog Marketing (532714) at https://us.i.posthog.com. The [event queue](../src/browser-events.ts) loads the [PostHog client](../src/analytics.ts) after window load. The client enables anonymous person profiles for campaign attribution. Session replay and feature flag requests are disabled.

## When capture runs

[Vite](../vite.config.ts) includes the public Marketing key in production builds, including the [Pages release](../.github/workflows/pages.yml). Development, tests and ordinary CI builds stay silent. An empty or mismatched `VITE_POSTHOG_KEY` disables capture.

Only `opencoaster.noriagentic.com` can load the SDK. WebDriver, Do Not Track, Global Privacy Control, a stored PostHog opt-out or inaccessible consent storage suppresses loading. After window load, the browser requests the SDK asynchronously during idle time where supported. Early events wait in a bounded queue. If the script fails, the loader discards them and gameplay continues.

On the live host, `noriAnalytics.enable()`, `.disable()` and `.status()` control console logging only. Logging defaults to off. A console message confirms a capture attempt, not delivery.

## Events

Every event carries `product=opencoaster` and `surface=game` or `surface=trailer`. The SDK's `before_send` hook keeps anonymous identifiers, browser and campaign metadata, the canonical page path and the fields below. It excludes player text, save names, DOM attributes and raw link URLs. No events run on the frame loop.

| Event                            | Trigger and properties                                                                                                                                  |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `$pageview`                      | Page load at `/` or `/trailer/`.                                                                                                                        |
| `opencoaster_renderer_selected`  | [Bootstrap](../src/app/bootstrap/index.ts) selects the final `renderer` after fallback, either `WebGL2` or `Canvas2D`.                                  |
| `opencoaster_game_started`       | [Park entry](../src/app/save-load/index.ts) sets `mode` to `sandbox`, `scenario` or `resume`. Resumes include loaded saves and multiplayer guest entry. |
| `opencoaster_coaster_cam_opened` | [Coaster Cam](../src/ui/coaster-pov-overlay.ts) opens and stays active through its first draw.                                                          |
| `opencoaster_trailer_played`     | The trailer video starts playing for the first time on that page.                                                                                       |
| `opencoaster_link_clicked`       | A recognized link is clicked. `destination` is `github`, `download`, `youtube`, `story`, `nori`, `jiro` or `game`.                                      |
| `$autocapture`                   | Masked link clicks only. Use the explicit link event for destination counts to avoid double counting.                                                   |

## Verification

Run `pnpm exec vitest run src/analytics.test.ts` to check eligibility, link classification and payload filtering. For browser checks, route the live hostname to a local production build in an isolated browser context and intercept PostHog traffic before navigation. Simulate a regular visitor for the positive case. Inspect the outgoing event properties and public key on both pages. Repeat with WebDriver, opt-out and development builds and expect zero PostHog requests.
