# Administration

Looking after the desk: who can use it, where its data lives, and how to get it back if something goes wrong.

## Sign-in and the change record

Sign-in is off until you create the first account. To turn it on, select **Turn on sign-in** at the top of Operations and choose a name and a password of at least 10 characters. From then on, everyone has to sign in. The first account is both Planner and Site admin.

| Role | Can do |
| --- | --- |
| Planner | Change plans, stock, sales, suppliers and purchasing |
| Buyer, Receiver | View only. Ordering and receiving move to Purchasing Manager |
| Site admin | Add people, change roles, reset passwords, restore backups and connect drives. Does not include Planner unless you give both |

Add people under **People & changes**. Accounts are closed, not deleted, so the record keeps their names. A session ends after 12 hours without use, when the password changes and when the server restarts. If it ends while you are editing, sign in again on the same page and your edits are still there.

**If a site admin forgets the password,** another site admin can reset it. Otherwise, run `node accounts.cjs reset "Name"` in this folder on the desk's computer. It prints a new password. Anyone who can use that Windows account can do this, so protect the Windows account too.

**People & changes** also lists every saved change to the desk with the time, the person, and the values before and after. This works with sign-in off too, but without names. Registers, delivery feeds, updates from Purchasing Manager and the Windows tray are listed under their own names. The desk cannot edit or delete an entry, and restoring a desk from a backup does not remove any. Material requirements and ID numbers follow from other changes, so they are not listed separately.

The Windows tray and monitor keep working without a password. They use a key that the server writes to `%LOCALAPPDATA%\ProductionDemandDesk\desk.key` at each start. It only reaches drive alerts, backups and the records download. The desk database and its backups contain scrambled (hashed) passwords, so keep them private.

![People and changes](img/changes.png)

## Recover unsaved work

| What you need | Where to start |
| --- | --- |
| Text still being edited when a tab closed | Reopen the same desk and editor in the same browser profile. Review any restored fields before saving. |
| A draft after a suite restart | Sign back in to the same account. Compare the draft with the current record. If the original editor or record changed, copy only the values you still need before choosing **Discard recovered draft**. |
| A saved order from an earlier date | Check **People & changes** and the database backups below. Restoring a draft never posts a sale. |

The browser keeps eligible draft fields locally. Password and file inputs are excluded. Treat the browser profile as private because ordinary notes and addresses can still appear in drafts. If you see **Draft storage unavailable or full**, keep the tab open and save the record before closing it.

Central can also retain drafts under `Central Storage Backups` in the Windows user folder. When a shared draft workspace is configured, check Central’s sync status and the originating computer before relying on recovery elsewhere. A Google Drive draft copy does not replace a database backup. See [how recovery evolved](history.md).

## Backups

The server saves a copy of the whole database when it starts and every hour if a desk has changed. Each copy is checked before it is kept. It retains the newest 24 copies plus the last copy from each of the 30 most recent days with a backup. If a backup fails, Overview shows a warning, the tray icon turns amber and the Windows monitor sends one desktop alert.

By default copies go to `backups` beside the local desk. A shared data root or linked installation can change the location. Check [which files are active](handoff.md#find-the-right-files) before moving them. Set `DESK_BACKUP_DIR` to override the destination. Protect these copies as business records.

### Restore a desk

Under **Settings → Backups**, select **Back up now** at any time. **Restore this desk** replaces only the active desk with the chosen copy, after backing up the current version. Other desks and OneDrive alert history are unchanged. Sales, receipts and other entries made after the chosen copy are removed from that desk. Files already in supplier folders are not changed.

For a lost or damaged database, stop the monitor and server first. Follow the [whole-database recovery steps](handoff.md#update-recover-or-retire). The active file can be outside the project. A publishing desk also needs the corresponding `outbox\desk` from the same point in time.

**Download records** in the same place saves the active desk as a text file with one JSON record on each line. It holds everything on the desk and its change history, and no passwords, so other programs can read it. It cannot be restored from.

## Shared data folder

To keep the desk's data beside Purchasing Manager's and Ledger's, set `DESK_DATA_ROOT` to one folder that all three use. The database then lives at `desk\desk.sqlite` inside it and backups in `snapshots\desk`. `DESK_DB` (a full path to the database file) and `DESK_BACKUP_DIR` still win when set, and without `DESK_DATA_ROOT` nothing changes. On Windows, save it as a [user variable](#settings-outside-the-desk).

The folder must be on the computer's own disk. The server refuses to start if it is inside a Dropbox, OneDrive or Google Drive folder, because syncing a live database can damage it or split it into conflicted copies. The program folder can stay in OneDrive for supplier folders; only the database moves out. To move an existing desk: choose **Quit** in the tray menu, make sure a recent backup exists, move `desk.sqlite` into the `desk` folder inside the data folder, save `DESK_DATA_ROOT` as a Windows user variable, then open **Production Demand Desk** from the Start menu. The server and the monitor refuse to start an empty desk while `desk.sqlite` is still beside the server or missing from the new place. An optional `site.json` in the folder names the site, currency and time zone, and the server refuses one that breaks the shared rules. See [docs/alignment/data-root.md](alignment/data-root.md).

## The tray icon

Right-click **Demand Desk** and choose **Check interval** to check OneDrive and registered suppliers every 1, 2, 5, 10 or 15 minutes. Five minutes is the default. The setting applies across all profiles and survives restarts. Shorter intervals increase cloud requests. Checks run sequentially, so a slow cycle can delay the next one. Desktop notifications still poll for recorded incidents every 15 seconds.

If an incident opens and clears between successful desktop checks, Windows sends a recovery notice for the recorded incident. The monitor skips acknowledged incidents and initializes from the latest change on first use. It cannot detect outages that begin and end between cloud probes. The monitor saves its progress locally and retries after notification submission failures.

Look for the **Demand Desk** cloud near the clock or under the hidden icons arrow. Teal with a check means connected with no open alerts, or the desk is running and no cloud drive was ever connected. Amber also shows a failed backup. Amber means paused or alerts need review. Red means the connection or monitor needs attention. The icon refreshes every 15 seconds.

- **Open desk** opens Operations in your browser and starts the server if it is not running. **Production Demand Desk** in the Start menu does the same and also starts the monitor.
- **Back up now** saves a copy if anything changed since the last one.
- **Restart desk** restarts only the server. **Quit** stops the server, feeds, backups and monitoring until you open the desk from the Start menu or sign in again. Both ask first. Save open edits before confirming.
- **Left-click** to review alerts across all profiles. Filter by business profile to see its supplier issues alongside any global OneDrive warnings. Select a row to read the details or acknowledge it. Acknowledgment leaves the issue open until cloud verification succeeds. Closing the window leaves monitoring running. Reopening it restores all open alerts.
- **History** shows alerts, acknowledgments and recoveries. Select **Include routine checks** to see every recorded check. **Older** and **Newer** move through 50 entries at a time. Select **All profiles** for connection history. The overall open count always includes every profile.
- **Limit history to local dates** includes both dates in your Windows time zone. The suggested range covers today and the previous six days. Clear the checkbox for all dates. Date filters apply only to history and its export.
- **Supplier name contains** searches for part of a name across the selected profiles. Matching ignores capitalization and treats punctuation literally. Active connection warnings stay visible. History and CSV exports include matching suppliers only. Use **Clear search** to include other suppliers and profile tests again.
- **Export history CSV** saves every matching page, newest first, using the profile, dates and routine check filters selected when you start the export. Timestamps are in UTC. Use a new filename. The default folder is local to your Windows account. The CSV can contain business and supplier names, so choose a private destination.
- **Right-click** to see the last verified cloud check and supplier count. **Check now** probes the saved connection and checks all registered suppliers. It never creates test folders or sends invitations.
- **Desktop alerts** shows the background process status. A heartbeat over one minute old or a failed notification turns the icon red even if OneDrive is connected. **Test desktop notification** sends one local Windows notification without changing alert history. If no banner appears, check Notification Center and Windows notification settings.
- **Pause monitoring for 30 minutes** suspends automatic privacy checks and reconnect attempts across all profiles. An in-progress check may finish. Existing alerts and delivery feeds stay active. **Resume monitoring** starts a new check. A server restart also ends the pause.

## Settings outside the desk

Save these as Windows user variables, then choose **Restart desk** from the tray icon. All are optional. Tokens and keys are secrets, so do not share them.

| Variable | What it does | If you leave it out |
| --- | --- | --- |
| `DESK_DATA_ROOT` | Keeps data in the folder shared with the other apps | Data stays in the desk folder |
| `DESK_DB` | Full path to the database file | `desk.sqlite` in the desk folder or data root |
| `DESK_BACKUP_DIR` | Where backups go | `backups` in the desk folder, or `snapshots\desk` in the data root |
| `DESK_POS_TOKEN` | Lets Sales or a register send sales | Closed |
| `DESK_DELIVERY_TOKEN` | Lets another program send delivery updates | Closed |
| `DESK_DHL_KEY` | Turns on DHL tracking | Off |
| `DESK_GOOGLE_CREDENTIALS` | Path to the Google key file for private Sheets | Off |
| `DESK_GOOGLE_DRIVE_DIR` | Google Drive folder for supplier files | `Production Demand Desk` in `G:\My Drive` on Windows |
| `DESK_GOOGLE_MY_DRIVE` | Where My Drive is, if not `G:\My Drive` | `G:\My Drive` |
| `DESK_SUPPLIER_DIR` | OneDrive folder for supplier files | `feeds` in the desk folder |
| `DESK_FEED_DIR` | Folder for delivery files | `feeds` in the desk folder |
| `DESK_RCLONE` | Path to your own rclone | Found or downloaded by setup |
| `DESK_SALES_URL` and so on | Where **Business apps** opens another app. Use an HTTPS address, or one on this computer, with no slash at the end | The app's usual port on this computer |
| `CENTRAL_BACKUP_ON_START` | `0` stops the desk from asking for a central backup when it starts | Asks at each start |

The other address variables are `DESK_PURCHASING_URL`, `DESK_SHIPPING_URL`, `DESK_LEDGER_URL`, `DESK_OPERATIONS_URL`, `DESK_WORKFLOW_URL`, `DESK_MAINTENANCE_URL`, `DESK_SAFETY_URL`, `DESK_TRAINING_URL`, `DESK_PAYROLL_URL`, `DESK_PORTAL_URL` and `DESK_SUPPORT_URL`. They are links only. The desk sends nothing there.

The [sample shop](install.md#try-the-sample-shop) ignores all of these. It opens at port 4386, or the one in `DEMO_PORT`.

`PORT` changes the address when you start the server by hand. The Windows monitor always uses 4387.

## Privacy

Server mode saves versioned desk state in the desk table linked to business in `desk.sqlite`. This is a local single-operator tool. Until [sign-in](#sign-in-and-the-change-record) is on, any local user with access to the service can see and change all desks. Keep the server private. The folder may sync via OneDrive, but a synced live database is at risk: set [`DESK_DATA_ROOT`](#shared-data-folder) to keep the database outside it. Avoid running multiple copies on a synced database. The original work and booking tables remain an independent prototype.

Opening [operations.html](../operations.html) directly uses separate browser storage with no live adapter or SQLite synchronization. Prefer server mode for reliable cross-page snapshots. Browser storage behavior for local files varies.

## For backup software

Backup software can copy the desk's files at the same moment as Purchasing Manager's and Ledger's. Send these to `/api/backups` with an `Origin` header of the desk's own address and the key from `%LOCALAPPDATA%\ProductionDemandDesk\desk.key` in `X-Desk-Key`. A site admin's session also works.

1. `{"command":"pause","seconds":120}` lets running work finish, for up to 25 seconds, then refuses every change. The answer holds an `id` and the time the pause ends, 1 to 300 seconds later. People can still view the desk. Registers and feeds get status 503 with `Retry-After` and should send again. If a drive check does not finish in time, the desk is not paused and the answer is 503.
2. Copy the files listed in `backup-manifest.json`, which the server keeps in the `desk` folder of the shared data folder. Paths in it start from the shared data folder.
3. `{"command":"resume","id":"..."}` ends the pause. Status 409 means the pause ended before the copy finished, so discard that copy and start again.

`GET /api/export` returns the records of every desk as JSON Lines in the [outbox format](alignment/outbox.md), plus people and their roles. Demand signals and material requirements have their shared types, and are included once a desk has its Week 1 Monday. Everything else has a type starting with `desk_`. Drive alert history is only in the database copy. Do not run `node accounts.cjs reset` during a pause, because it changes the database directly.
