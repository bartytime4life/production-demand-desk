# Business Suite validation

**Two disposable Windows installations completed the install, integration, update, recovery and removal cycle.** The first run exposed a certificate issue in the updater and a folder lookup issue in Workflow’s test scripts. The second run used local fixes. The published installers tested here do not include those fixes.

## Release paths

| Guest | Installed | Scheduled update | Verification |
| --- | --- | --- | --- |
| A | [Build 23](https://github.com/bartytime4life/Business-Central-storage-Backup/releases/tag/suite-23-1-809fd331e8) | [Build 25](https://github.com/bartytime4life/Business-Central-storage-Backup/releases/tag/suite-25-1-62de6d8ab6) | Windows verified the release download after Python failed to establish the issuer. Retrying the scheduled task updated five components. The saved desk survived. |
| B | Build 23 | [Build 26](https://github.com/bartytime4life/Business-Central-storage-Backup/releases/tag/suite-26-1-94ea6e9b60) | Reproduced the missing issuer on a clean machine. Installed the corrected updater in the guest and ran the scheduled task. Seven components updated. A repeat check reported all enrolled apps current. |

Both guests ran Windows Sandbox x64 with a clean per-user profile. The setup executable matched the release SHA-256 value `1929522702ae03d5b5cee597adb24ce6c88cc4cae99e5163e996055531b4a2db`. Setup installed private Node.js 24.24.0 and Python 3.14.11 runtimes. Only test inputs and a dedicated output directory were mapped from the host.

## What passed

| Check | Observed result |
| --- | --- |
| Start menu | Eleven shortcuts. Central Storage Backup opened and all ten local web apps returned HTTP 200. |
| Sales to fulfillment | The seven-app scenario followed `SO-1001 → DS-0001 → MR-0001 → PR-1001 → SH-0001`. Three kits required five tubes. After the first shipment, Ledger showed two units to invoice at $123.45 each. The remaining shipment, return and reversal reconciled to three fulfilled units. |
| Purchasing and Workflow | Two reviews, issue, partial receipt of four and final receipt of ten. The inbound task cleared. Workflow retained its assignment on refresh. |
| Shipping | The desk and shipping app agreed on outstanding units, manual acknowledgments, damaged goods and cancellation. |
| Specialist apps on build 26 | Maintenance 9/9, Compliance & Safety 8/8, Training 12/12. Optional Workflow routing and Safety restore checks ran with no skips. |
| Recovery | Verified archive contents and ran SQLite integrity checks on nine restored databases. Queried the recovered desk by ID. The original shared folder stayed separate. |
| Desk removal and reinstall | Checked default removal, settings cleanup and reinstallation with retained records. Verified the saved desk through the local API after reinstalling. |
| Full retirement | Used the [manual suite procedure](uninstall.md#remove-the-whole-suite). Verified both scheduled tasks, the suite menu and private runtime folders were gone, all ten service ports closed and the separate records remained. |

## Recheck after changing a release

1. Start a clean VM, verify the previous installer and run `BusinessSuiteSetup.ps1 -Quiet`. Confirm the backup and update tasks. Never use an operator’s active profile for removal tests.
2. Point the [connected apps](connect-apps.md) at a disposable site. Start each shortcut. Give Maintenance temporary credentials and use Ledger online. Record one synthetic desk ID before the upgrade.
3. From each installed application folder, use its own runtime. Set `SALES_SMOKE_PYTHON` to Accounting’s virtual environment Python. Run `node scripts/suite-smoke.mjs .. --workflow` in Sales, then the suite, network, purchasing and dock smoke scripts in Workflow with the same parent folder. Run `node scripts/check-shipping.mjs "../Shipping & Receiving"` in the desk.
4. For the three specialist apps run `node --test` from each folder with the installed Node and Python on the guest process path. Set `WORKFLOW_SOURCE` to the Workflow folder and `TEST_CENTRAL=1`. Check skipped counts.
5. Start the registered Business Suite Updates task. Inspect `Updates\status.txt` and the task result, then run it again. Check the original desk ID and repeat the app checks. The updater can replace itself with the release copy, so verify which version is running when retesting a local change.
6. Wait for automatic backup to finish before requesting another copy. Restore to a different directory and verify a known record. Complete removal, check the retained paths and discard the VM.

The updater change uses Windows HTTPS certificate validation when Python cannot build an issuer chain for the GitHub release. It retains the size limit, publisher checks and archive digest verification. Twelve updater regression tests passed. Workflow’s test scripts now accept both repository names and installed folder names.

These checks used synthetic records and local services. They did not exercise external customer accounts, live supplier permissions, Windows sign-out and sign-in, or upgrades from every historical release. The suite installer ran unattended. The desk removal tests invoked the PowerShell entry point directly.
