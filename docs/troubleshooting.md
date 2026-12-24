# Troubleshooting

Find what you see, then try the fix. The log often names the cause. Right-click the **Demand Desk** icon and choose **Open server log**.

## Setup and starting

| What you see | What to do |
| --- | --- |
| `setup.cmd` closes or says a script is blocked | Your organization may block scripts. Ask the person who manages the PC. |
| "Another program is using port 4387" | Close the program it names, then run setup again. |
| Setup stops and says the data is in another folder | Your records are in the desk folder you used before. Run `setup.cmd` there, or move the folder's data first. Nothing was changed. |
| Setup could not download something | Check the internet connection and run `Install.cmd` again. |
| The desk page does not open | Choose **Production Demand Desk** in the Start menu. It starts the desk if needed. |
| The desk is empty after an update or move | Do not enter anything. You are probably looking at a second copy. Find the folder with your `desk.sqlite` and run `setup.cmd` there. |
| No icon near the clock | Look under the hidden icons arrow. If it is missing, open the desk from the Start menu. |
| Windows warns about BusinessSuiteSetup.ps1 | The script is not signed. Only continue if you downloaded it from [its release page](https://github.com/bartytime4life/Business-Central-storage-Backup/releases/latest). |

## Saving

| What you see | What to do |
| --- | --- |
| "Desk changed. Refresh and retry." | Someone or another app saved first. Reload the page and enter the change again. |
| "New data available" | The desk changed while you were typing. Finish or discard your edits, then reload. |
| You are asked to sign in while editing | Sign in on the same page. Your edits are still there. |
| A movement or order is refused for a part | Purchasing Manager looks after that part now. Record it there. |

## The plan

| What you see | What to do |
| --- | --- |
| A job is **Late** | Read the **Constraint** column. Add overtime, raise the priority, bring in a delivery or agree on a later week. |
| A job is **Unscheduled** | No week can take it. Check the work center's minutes, the parts and the planning weeks. |
| A part has no purchase proposal | In **Settings → Automatic rescheduling**, check that proposed purchases are allowed. A part with a tracked open order gets no proposals until that order arrives. |
| Everything is planned in the past | Record finished work, then choose **Plan from Week N**. |
| A build is refused | A part is short at that location. Transfer stock, or choose **Use N** for the number you can build. |
| Bullwhip shows no ratio | Sales did not change from week to week, so there is nothing to compare with. |

## Backups and other apps

| What you see | What to do |
| --- | --- |
| The icon is amber | Click it. Checks are paused, an alert needs review or a backup failed. |
| A backup failed | Open **Settings → Backups** for the reason. Check that the drive has space and the folder exists. |
| Central Storage Backup says protected projects are missing | An app folder was moved or deleted. Put it back. See [Can I delete the folder?](uninstall.md#can-i-delete-the-folder) |
| The other apps do not see the desk | In **Settings → Export files**, check that it is on and shows no problem, then choose **Publish now**. Both apps need the same `DESK_DATA_ROOT` folder. |
| **Business apps** says an app is not running | Start it from **Start → Business Suite**. If it runs on another computer, [set its address](administration.md#settings-outside-the-desk). |
| Sales cannot send an order | Both apps need the same `DESK_POS_TOKEN`, and Sales needs this desk's ID. Product names must match. |

## Questions

**Can two people use it at once?** Several pages can be open on the same PC, and the desk stops one from overwriting another. Other PCs cannot open it.

**Does it need the internet?** Not for daily work. Setup, updates, tracking and drive checks need it.

**Where are my records?** In `desk.sqlite`, in the desk folder unless you chose another place. **Settings → Backups** can download them as text.

**What if the PC breaks?** You need a copy that was not on it. Set `DESK_BACKUP_DIR` to another drive, or copy the backups away regularly.

**Does it work on a Mac or Linux?** The server does. Run `node server.cjs` with Node.js 24. The installer, monitor and tray icon are for Windows.

**Is it accounting software?** No. Its money figures are planning estimates. Ledger does the accounts.
