# Uninstall

The Windows uninstaller stops the desk and removes its shortcuts and monitor for the current account. **The program folder, records and backups stay on disk.** For a manual Node session, stop the server with Ctrl+C.

## Remove the desk

1. Save open edits. Choose **Settings → Backups → Back up now** and verify the latest copy. Check the [handoff sheet](handoff.md) for custom locations.
2. Double-click `uninstall.cmd` in the desk folder.
3. Check the two paths it shows. They are your records and your backups.
4. Type `y` and press Enter.

If the desk is running, the uninstaller tries one last backup. **A failed backup produces a warning and removal continues.** Verify that the tray and shortcuts are gone and that the two paths still contain your files. To bring everything back, run [`setup.cmd`](install.md) in the same program folder and confirm a known record before entering new work.

If you use custom folders inside `%LOCALAPPDATA%\ProductionDemandDesk`, use the default removal. The optional `-RemoveSettings` cleanup removes items there except `Exports` and, for linked installations, `monitor-config.json`. Move custom data to a safe location before considering that option.

| | `uninstall.cmd` | `uninstall.cmd -RemoveSettings` |
| --- | --- | --- |
| Shortcuts, monitor and tray icon | Removed | Removed |
| Logs, drive sign-ins and private rclone | Kept | **Deleted** |
| Records, backups and supplier files outside the monitor settings folder | Kept | Kept |
| Alert history in the standard `Exports` folder | Kept | Kept |
| Windows user variables such as `DESK_DATA_ROOT` | Kept, and listed for you | Kept, and listed for you |
| Central Storage Backup, Node.js and Python | Kept, because other apps can use them | Kept |

Add `-Yes` to skip the question. Use `-RemoveSettings` with care if you keep other apps. Central Storage Backup uses the desk's Google Drive sign-in for its cloud copies of drafts.

## Can I delete the folder?

```mermaid
flowchart TD
    A{"Do other apps still use<br>Central Storage Backup?"} -- Yes --> K["Keep the folder"]
    A -- No --> B{"Do you still need<br>the records?"}
    B -- Yes --> C["Copy desk.sqlite, backups<br>and feeds to a safe place"]
    B -- No --> D["Delete the folder"]
    C --> D
```

> [!WARNING]
> Central Storage Backup expects every app it has ever protected. If the desk folder disappears, it stops backing up **all** your apps, and their updates stop too. Keep the folder and nothing else changes.

If you must delete it while other apps stay:

1. Copy `desk.sqlite`, `backups` and `feeds` to a safe place.
2. Close Central Storage Backup. In `Central Storage Backups` in your user folder, make a copy of `apps.json`.
3. In `apps.json`, remove the entry for the desk folder.
4. Move `status.json` out of that folder. The backup app starts a new one.
5. Delete the desk folder, then open Central Storage Backup and run a backup. Check that it finishes.

## Remove the whole suite

Business Suite has no single uninstaller, so this is done by hand. The order matters, because starting any app puts the daily backup task back.

1. Open Central Storage Backup, run a backup and check that it finishes.
2. Run the desk's `uninstall.cmd`, then quit every other app including the backup panel. Closing a browser tab can leave a local server running. Stop each server from its own console and wait for any running backup or update to finish.
3. In **Task Scheduler**, delete **Central Storage Backup** and the task whose name starts with **Business Suite Updates**.
4. In the Start menu folder, delete **Business Suite**. Press **Win+R** and enter `shell:programs` to open it.
5. **Move your data out first.** App folders inside `%LOCALAPPDATA%\Programs\Business Suite` can contain databases. Copy the whole folder somewhere safe, then delete the original.
6. If no other apps use the private runtimes, remove `%LOCALAPPDATA%\CentralStorage` and `%LOCALAPPDATA%\Business Central Storage Backup`. Leave system installations alone.
7. Search Start for **Edit environment variables for your account** and remove the ones you added, such as `DESK_DATA_ROOT`.

Keep these until you are sure you will never need the records:

- `Central Storage Backups` in your user folder, which holds every archive.
- `.sales` and `.workflow` in your user folder, which hold Sales and Workflow data. An older Sales folder has a longer name that ends in `-sales`.
- `.maintenance-desk` and `Business Suite Data\Safety`, `Business Suite Data\Training` and `Business Suite Data\Payroll` in your user folder. Check any custom home folders before retiring the PC.
- The shared data folder, if you set one up.

Confirm the Start menu folder and both scheduled tasks are gone. Verify that the saved archive and data folders are still readable. This removes the applications while retaining records. See the [Windows Sandbox test](suite-validation.md) for what was verified.

## Without Windows

Stop the server with Ctrl+C. The desk adds nothing outside its own folder unless you set a path yourself.
