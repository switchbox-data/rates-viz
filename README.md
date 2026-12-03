# rates-viz

An interactive explainer of how a volumetric delivery rate behaves as homes adopt heat pumps, and what a heat pump rate changes.

Twenty homes stand in for a residential class of one million customers with a fixed revenue requirement. Step adoption up and watch the default rate fall, heat pump homes pay above their fair share and fossil-heated homes pay below it. Offer a heat pump rate at any point, then auto-enroll the existing heat pump homes.

## Controls

- Left / right arrows: adoption, one home (5%) at a time. Space plays it through.
- `H`: offer a heat pump rate from the current adoption level.
- `E`: auto-enroll existing heat pump homes onto it.
- `R`: reset. `,`: assumptions (kWh, starting rate, share of fixed recovery, share of overpayment removed).
- A scene can be opened by URL, e.g. `?adopted=8&offered=4&enrolled=1`.

## Develop

```sh
bun install
bun run dev
bun test
bun run build
```

The arithmetic is in `src/model.ts`, with tests in `test/model.test.ts`. Pushing to `main` deploys to GitHub Pages.
