# Mail Step 4 UI audit (2026-12-01)

## Scope

This audit reads the shipped client bundle under `client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src` and exercises the shipped Detail parser and `U.renderDetail` method. It does not modify production code, the client bundle, the live server, or `server/storage/state.json`.

## Automated evidence

`node --test server/tests/mail-ui-render.test.cjs` completed with **2 pass, 0 fail**.

The test builds a real 2422 Detail payload with:

- UTF-8 sender/title/body, including emoji and newline characters;
- three attachments;
- `gotLines = 0b0000000000000101`;
- fixed tail `zhenqi:i32=0, instanceCount:u8=0, hoursCount:u8=0, gotLines:u16=5`.

The payload is parsed by the unchanged shipped `pt` parser from `chunk-D4TFO44D.js`. The headless Edge run then invokes the unchanged shipped `U.renderDetail` method against DOM nodes. Observed result:

- body text is rendered with the exact UTF-8/newline content;
- attachment slots 0 and 2 receive `is-got` and are not claimable;
- attachment slot 1 remains `is-claimable` and is not `is-got`;
- parser tail values remain `zhenqi=0` and `gotLines=5`.

This verifies the payload-to-DOM mapping and the gotLines bit interpretation. It is a DOM behavior check, not a full game-window visual screenshot review; art assets, tooltips, scrollbars, and responsive skins are not loaded.

## Client behavior requiring attention

The second passing test records an existing client behavior in `main.js`: the `ClaimItem` branch of `ky.handleResult` updates the list row through `onRow`, handles `Gone` by invalidating the detail, but does not patch `details[id].gotLines`, call `onDetail`, delete the cached Detail, or issue a Read request after a successful Result. Therefore a successful Result-only `2406 ClaimItem` can leave an already-open detail view showing the old claim state until another Detail/Page refresh arrives. The server state and inventory can be correct while that open view is stale.

No fix was applied because the requested audit scope excludes production/client changes. If the protocol remains Result-only for 2406, a follow-up client change or an additional Detail response should be considered and covered by an end-to-end test.

## Files added

- `server/tests/mail-ui-render.test.cjs` — parser/render audit and regression observation.
- This report.
