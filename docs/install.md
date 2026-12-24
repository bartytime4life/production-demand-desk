# Install and update

![What install, update and uninstall each do](img/lifecycle.svg)

There are two ways to get the desk. Choose the first if you only want the desk, and the second if you want all the business apps.

| | The desk alone | Business Suite |
| --- | --- | --- |
| You run | `setup.cmd` in this folder | [BusinessSuiteSetup.ps1](https://github.com/bartytime4life/Business-Central-storage-Backup/releases/latest/download/BusinessSuiteSetup.ps1) |
| You get | The desk and Central Storage Backup | Central Storage Backup and eleven business apps |
| Updates | When you run setup again | Checked at sign-in and every 15 minutes |
| Needs | Windows and internet for the first setup | Windows and internet |

> [!IMPORTANT]
> If the desk is already on this PC, run its `setup.cmd` before you install Business Suite. The suite then finds and keeps your copy. Otherwise it can add a second, empty desk.

## The desk alone

1. [Download the desk](https://github.com/bartytime4life/production-demand-desk/archive/refs/heads/main.zip) and extract it to a folder you will keep, or clone the repository with Git.
2. Double-click `setup.cmd`.
3. Operations opens in your browser. Choose **Create desk**, or **Create bicycle example** to look around.

By default the database lives in the extracted folder. Choose a local folder outside cloud sync or configure a [shared data folder](administration.md#shared-data-folder) before entering records.

### Which command should I use?

| Command | Purpose |
| --- | --- |
| `setup.cmd` | Set up or refresh the Windows desk, monitor and backup integration |
| `setup.cmd -NoUpdate` | Run setup with this copy of the program, skipping Git pull |
| `Install.cmd` | Run the backup and dependency setup only. Use this to retry a backup setup warning |
| `node server.cjs` | Run manually with Node 24 or newer until Ctrl+C. Windows can still request Central backups |
| `uninstall.cmd` | [Remove Windows integration](uninstall.md) and keep the data |

**Verify the result.** Open Operations at [127.0.0.1:4387](http://127.0.0.1:4387/operations.html), check the tray icon and confirm the expected desk. Verify the newest backup separately. If an existing desk is missing, check the [active paths](handoff.md#find-the-right-files) before creating a replacement.

### Install or update on Windows

Double-click `setup.cmd` in this folder. Use it for the first install, for every update and after moving the desk. You do not need to sign out of Windows.

1. If the folder is a Git checkout on `main`, setup attempts a fast-forward pull. If that fails, it warns you and continues with the current files. Otherwise it installs the version already in the folder. To update a folder without Git, copy the new files over the old ones and run setup. Keep `desk.sqlite`, `backups` and `feeds`.
2. Setup finds Node.js 24 or newer or installs a private copy for the monitor. For optional Google Drive and OneDrive checks, setup reuses DESK_RCLONE or the local rclone install. If absent, it downloads and verifies rclone 1.76.1 for this Windows account. Drive sign-in stays manual. If offline, retry Install.cmd later to enable drive checks.
3. It stops the running desk, installs the background monitor, starts the server and opens Operations. Save open edits first. On a first install, choose **Create desk** there.

If your working desk still runs from a separate development checkout, back it up first. From a clean, auto-updated copy with no local desk.sqlite, run **powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\install-monitor.ps1 -LinkExisting**. The next Windows sign-in starts the monitor and server from the updated copy. The original database, feeds, backups, and development checkout stay in place. Explicit Windows path settings take precedence. Keep both folders available. The monitor refuses to start a new empty database when the linked file is unavailable.

The first start creates `desk.sqlite` and later starts back it up. If your desk data is in the previously installed folder and the new folder has none, monitor setup refuses to start a blank desk. Dependencies may already have been updated. To skip the Git update, run `setup.cmd -NoUpdate`.

Setup and **Restart desk** start the server again without anything you set only in a terminal. Save settings such as `DESK_POS_TOKEN` and `DESK_BACKUP_DIR` as Windows user variables instead: search Start for **Edit environment variables for your account**, add them under **User variables**, then choose **Restart desk**.

Setup allows its own scripts to run without changing the Windows script policy. A policy set by an organization can still block them.

### What setup puts on your PC

| What | Where |
| --- | --- |
| Your records | `desk.sqlite` in the desk folder |
| Backups | `backups` in the desk folder |
| Supplier files | `feeds` in the desk folder |
| Logs, settings and drive sign-ins | `%LOCALAPPDATA%\ProductionDemandDesk` |
| Shortcuts | Start menu and Windows Startup folder |
| Private Node.js, if needed | `%LOCALAPPDATA%\CentralStorage\Node` |
| Private Python for the backup app, if needed | `%LOCALAPPDATA%\Business Central Storage Backup\Runtime` |
| Daily backup task | **Central Storage Backup** in Task Scheduler |

## Try the sample shop

Double-click `Demo.cmd`, or run `node server.cjs --demo` with Node.js 24. It opens Smoky Hill Cycles, a made-up bike shop in the middle of a busy season, at `http://127.0.0.1:4386`.

It runs beside your own desk and never reads or changes your records. What you enter is gone when you close its window.

## Business Suite

[Business Suite](https://github.com/bartytime4life/Business-Central-storage-Backup) installs the desk, Purchasing Manager, Shipping & Receiving, Ledger (Accounting), Sales, Operations, Workflow, Compliance & Safety, Continuing Education & Training, Maintenance, Payroll and Central Storage Backup.

1. Save open edits. If you already use any of these apps, run each one's own setup first.
2. Download [BusinessSuiteSetup.ps1](https://github.com/bartytime4life/Business-Central-storage-Backup/releases/latest/download/BusinessSuiteSetup.ps1), then right-click it and choose **Run with PowerShell**.
3. Open **Start → Business Suite** to find the apps.

New apps go to `%LOCALAPPDATA%\Programs\Business Suite`. Apps you already had stay where they are. To see what the updater did, open `Updates\status.txt` in that folder.

> [!NOTE]
> The script is unsigned. Compare `Get-FileHash .\BusinessSuiteSetup.ps1 -Algorithm SHA256` with the entry in `SHA256SUMS.txt` on the [same release](https://github.com/bartytime4life/Business-Central-storage-Backup/releases). Stop if they differ. See the [isolated installation results](suite-validation.md).

Installing the suite does not connect the apps to each other. See [Connect your apps](connect-apps.md) for that.

## Move the desk

1. Right-click the **Demand Desk** icon near the clock and choose **Quit**.
2. Move the whole folder, including `desk.sqlite`, `backups` and `feeds`.
3. Run `setup.cmd` in the new place.

To use another PC, do the same with a copy of the folder. Stop using the first copy, because the two will not stay in step. If you use a shared data folder, copy that too. Settings saved as Windows user variables and drive sign-ins do not move with it.

## Background monitoring

Setup adds **Production Demand Desk** to the Start menu. It also installs a shortcut named **Production Demand Desk Monitor** in your Windows Startup folder and starts it immediately. When installed, open [Operations](http://127.0.0.1:4387/operations.html#permissions) directly. The background process starts the regular desk server on port 4387 if needed, including its configured feeds. It checks for new alerts every 15 seconds. OneDrive checks normally run every five minutes for saved suppliers across all profiles. No browser is required.

Windows desktop alerts use **Production Demand Desk** in Settings > System > Notifications. Banners depend on your notification and Do Not Disturb settings. The alerts omit supplier names. Check Operations for details. The monitor retries failed notification submissions and warns when the desk is unavailable for about a minute or a connected cloud probe is more than three check intervals old. No invitations are sent.

Keep the program files available locally. If you sync the program folder, store the live database outside it. The monitor runs in your signed-in session, including when locked. It pauses during sleep and stops at sign-out. To disable future launches, open **Win+R**, enter `shell:startup`, and remove **Production Demand Desk Monitor**. Choose **Quit** in the tray menu to end the running monitor and server. For troubleshooting, choose **Open server log** in the tray menu. It is `%LOCALAPPDATA%\ProductionDemandDesk\server.log` and records server starts, failed backups and the reason for a crash. The previous log is kept as `server.log.old`. Also see `%LOCALAPPDATA%\ProductionDemandDesk\monitor-status.json` for the latest heartbeat. After updating or moving the desk, run `setup.cmd` again.

## Start it by hand

Use this on a computer without Windows, or to run the desk without its monitor and tray icon. Those are for Windows only.

From this folder run `node server.cjs` with Node 24. Open [the local operations desk](http://127.0.0.1:4387/). Stop it with Ctrl+C. The server binds to loopback and needs no packages. Use the numeric address shown in the terminal. Set PORT before startup to change the port.

Choose **Create bicycle example** for a worked case or **Create desk** to start with your own product, using one of the ten business profiles. See [Set up your first product](user-guide.md#set-up-your-first-product). Each desk supports multiple products across 1–520 relative weeks. Inventory, supplier records, incoming orders, purchasing budget and work centers are shared inside a desk. Other desks stay independent. Existing single-product data opens automatically and saves in the new format on the next successful edit.

## Central Storage Backup

After the server starts listening, it asks Windows Task Scheduler to run the **Central Storage Backup** task. Starting or restarting the server through the desktop monitor also requests a backup.

Windows setup includes an offline copy of [Central Storage Backup](https://github.com/bartytime4life/Business-Central-storage-Backup). Run **Install.cmd** to set up backups. Windows setup reuses Node.js 24+ with SQLite and Python 3.13+ with Tk and SQLite. On x64 and ARM64, setup downloads missing runtimes from Nodejs.org and Python.org, verifies their checksums and installs private copies for this account. Downloads require internet access. Existing installations and the system PATH stay unchanged. To run npm without a system installation, use **powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\Ensure-Node.ps1 npm --version** and replace **--version** with your npm arguments. Both setup.cmd and direct npm installs include this step. The first app installs the backup panel in a sibling folder and registers the daily 9 AM task for the signed-in account. Subsequent installs reuse it. Existing schedules and cloud settings are preserved. Open **Launch.cmd** in the backup folder to check the last archive. If setup fails, correct the reported issue and rerun Install.cmd. Set `CENTRAL_BACKUP_ON_START=0` to skip automatic setup and backup requests during testing.

Next: [set up your first product](user-guide.md#set-up-your-first-product).
