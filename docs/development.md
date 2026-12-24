# Development

The desk is plain JavaScript. It needs Node.js 24 and no packages.

```text
server.cjs            Local web server, saving and access checks
core/operations.js    Every business rule: change() and analyze()
desk.js, planning.js  The pages
connectors.cjs        Carrier, sheet and supplier file updates
purchasing.cjs, shipping.cjs, budgets.cjs    Records read from the other apps
outbox.cjs            Records shared with the other apps
accounts.cjs          Sign-in and roles
backups.cjs           Backup and restore
apps.cjs, apps.js     Links to the other apps and the state of each connection
demo.cjs              The sample shop, from scripts/docs/sample-desk.cjs
*.ps1, *.cmd          Windows setup, monitor, tray icon and uninstall
docs/                 These guides
```

## Run and test

Use Node 24. No package installation is needed for the default tests. GitHub Actions runs these commands on Windows for pushes and pull requests.

- `npm test` runs the Node suite with temporary files, local servers and simulated cloud services. It disables live OneDrive test modes.
- `npm run test:monitor` runs the Windows desktop alert checks.
- `npm run test:setup` installs and updates a temporary desk. It only runs in CI because it replaces the installed desk.

Additional checks run on demand.

- `npm run test:browser` uses Playwright and installed Chrome against an in-memory server. GitHub Actions runs it on Linux.
- `npm run test:shipping -- "../Shipping---Receiving"` runs both apps against temporary databases and shared files. Supply the path to a trusted local checkout that includes [customer returns](https://github.com/bartytime4life/bartytime4life-Shipping---Receiving/pull/3). It verifies the remaining quantity to ship, manual confirmations, damaged goods and cancellation, then removes its test folder.
- `npm run test:google-drive` stages a [live Google Drive test](../feeds/README.md#google-drive-options) with a separate OneDrive supplier in each profile. It waits for two changes from Drive web.
- `npm run test:onedrive` requires Windows and OneDrive Files On-Demand. It creates a temporary `desk-onedrive-*` folder, writes synthetic supplier updates, marks the files online-only and verifies retrieval and replanning. It removes its fixtures on completion. This checks this PC's sync path. It does not test a second device or supplier access.

Both live tests use the Windows `OneDrive` folder for OneDrive fixtures. Set `DESK_TEST_ONEDRIVE_ROOT` to choose another synced folder. If neither variable is set, run from a checkout inside OneDrive. The standard suite uses temporary local folders.

## Change the guides

The guides in `docs` are the only copy. The GitHub wiki is built from them.

| To update | Run |
| --- | --- |
| Charts | `node scripts/docs/charts.cjs` |
| Diagrams | `node scripts/docs/diagrams.cjs` |
| Screenshots | `node scripts/docs/screens.cjs`, which needs Playwright |
| A preview of the wiki | `node scripts/docs/wiki.cjs some-empty-folder` |
| [Supply comparison](pilot.md) and offline HTML | `node scripts/docs/compare.cjs` |

The charts and screenshots come from a sample shop in `scripts/docs/sample-desk.cjs`, planned by the desk's own code. `npm test` checks that every link, anchor and image in the guides exists, that the sample figures quoted in them are current, and that the desk's help covers every page.

### Publish the wiki

The [project wiki](https://github.com/bartytime4life/production-demand-desk/wiki) is already initialized. Edit the guides in `docs` and check the [publication run](https://github.com/bartytime4life/production-demand-desk/actions/workflows/wiki.yml) after a merge. For a new repository, initialize it once using these steps.

A site owner does this once:

1. In the repository on GitHub, open **Settings → General → Features** and tick **Wikis**.
2. Open the **Wiki** tab, choose **Create the first page** and save it as it is.
3. Open **Actions → Publish wiki** and choose **Run workflow**.

After that, each change to `docs` on `main` updates the wiki. Edit the guides here and not on the wiki, because the next update replaces those pages. Pages you add to the wiki yourself stay.

## The profile planner

Open [the profile planner](../index.html) locally. Pick a preset or combine profiles. This is a design preview using examples. It stores no business data. The [SQLite model](../core/schema.sql) is a separate executable prototype.

## Organize around what the customer expects

One business can handle several kinds of work. Put the profile on each job. Keep the customer's requested outcomes on separate lines. This lets a studio fabricate a set, hire a crew and deliver a video under one request without counting internal tasks as customer deliveries.

```text
Business
  Party ── requests ── Demand ──< Line ──< Work_line >── Work ── optional provider (Party)
                                              │            │
                                           Receipts     Bookings >── Resource
```

| Desk view | Question it answers | Source |
| --- | --- | --- |
| Intake | Who needs what, how much and by when? | Party, demand and lines |
| Planning | Which jobs cover each line? What still needs an owner? | Work and work_line, with optional external provider |
| Calendar | What time is reserved for each person, room or machine? | Resource and booking |
| Operations | Which jobs are blocked or ready for review? | Work state and profile checklist |
| Acceptance | How much has the customer accepted? | Receipts and balance |
| Reporting | Which confirmed lines are overdue? | Positive balance with due_at before now |

## Worked example: product launch

A client orders 12 stage panels, two spare panels and one finished film. The shop makes eight main panels and both spares in one run. A supplier provides the remaining four main panels. Record eight against the main line and two against the spare line. The main balance stays at four until the supplier's pieces are accepted. The shoot and edit both support the film line. Only acceptance of the finished cut consumes its single unit.

Book the hall separately for the shoot and event. Adjacent slots are allowed. If a rental is internal, reserve the kit for the full hire period. If the client orders rental as a deliverable, add its own line and agree on the acceptance point. Never total panels, minutes and cuts together.

## Extension rules

1. Add a record to [profiles.js](../profiles.js) with a unique stable ID, display name, job label, example output, unit, resource, steps, fields and acceptance evidence. The planner discovers it automatically. Existing presets are optional shortcuts in index.html.
2. Reuse a profile for vocabulary or checklist changes. Add a separate module when a rule needs its own data or enforcement. For example, inventory needs movements and lots, rentals need custody and damage records, and media needs asset versions and approval history. Link these records by business and job or line.
3. Keep the lifecycle small. Confirm demand before recording acceptance. Move jobs through planned, active, blocked and done as appropriate. Release reservations when cancelling. Derive fulfillment from receipts. Job completion alone does not close demand.
4. Use one integer unit per line and UTC epoch seconds for timestamps. Store each exclusive capacity slot separately. Replace bookings in a single transaction. Enable foreign keys on every connection.

## Implementation boundary

Run `node test.cjs` from this directory with Node 24. No package installation is needed. The checks load SQLite in memory and exercise the planner logic with a simulated document.

The schema enforces references within a business, booking conflicts and acceptance limits on ordinary inserts. The profile fields and proof labels are illustrative. The database does not save checklist progress or enforce profile definitions. The next implementation step is a service that saves versioned profile choices and validates job transitions, ownership, evidence and cancellation in transactions. Add authenticated business access, an audit trail and a correction process for accepted quantities before live use. Composite keys alone do not control read access.
