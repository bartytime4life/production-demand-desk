<p align="center"><img src="docs/img/hero.png" alt="Production Demand Desk. Know what to build and buy next." width="100%"></p>

<p align="center">
  <strong><a href="https://github.com/bartytime4life/Business-Central-storage-Backup/releases/latest/download/BusinessSuiteDemoKit.zip">⬇ Download the customer demo kit (ZIP)</a></strong><br>
  11 interactive demos, screenshots and printable briefs · Extract the ZIP and open <strong>Start here.html</strong> · No installation required
</p>

<p align="center">
  <a href="https://github.com/bartytime4life/production-demand-desk/actions/workflows/ci.yml"><img src="https://github.com/bartytime4life/production-demand-desk/actions/workflows/ci.yml/badge.svg?branch=main" alt="Automated checks on main"></a>
  <a href="docs/compare.html"><img src="https://img.shields.io/badge/interactive_demo-offline-07685c" alt="Offline interactive sample"></a>
  <a href="docs/buyer-brief.pdf"><img src="https://img.shields.io/badge/customer_brief-PDF-225675" alt="Printable customer brief"></a>
</p>

# Production Demand Desk

**Can we promise this order with the parts and shifts we have?** Production Demand Desk gives small manufacturers a weekly build schedule, a dated buying list and a way to see which delivery promises depend on new purchases.

**[Open the wiki](https://github.com/bartytime4life/production-demand-desk/wiki)** · [Try the sample plan](docs/pilot.md) · [Install](docs/install.md) · [Connect the suite](docs/connect-apps.md) · [Get help](docs/troubleshooting.md) · [Uninstall](docs/uninstall.md)

<p><b><a href="docs/compare.html">Compare two production plans</a></b> · <a href="docs/buyer-brief.pdf">Printable brief (PDF)</a><br>
Switch between confirmed supply and proposed purchases to see which bikes fit. Choose <b>Download raw file</b> on GitHub, then open the saved HTML in your browser. The sample works offline.</p>

## The buying decision

At Smoky Hill Cycles, a fictional shop, the plan calls for **514 bikes**. Stock and confirmed receipts cover 250. The first gap appears in week 9, when 34 bikes have no production slot.

![250 bikes fit with confirmed supply. All 514 fit if 43 proposed purchases arrive on time.](docs/img/supply.svg)

[Follow the buyer’s walkthrough](docs/pilot.md) to inspect each due week and print a planning summary. The comparison uses the actual scheduler with sample data. It places no orders.

## What it does for you

| Planning question | What the desk shows |
| --- | --- |
| **Will the work fit?** | Compares required minutes with each shift and moves flexible work where capacity allows. |
| **When should we buy?** | Works back from the build week using the supplier lead time. |
| **What changed?** | Recalculates the plan when a linked delivery moves. Check the schedule for constraints. |
| **What can we build now?** | Checks parts at the selected location before you record a build. |
| **Who changed the count?** | Keeps a change record, with operator names after sign-in is enabled. |

## See it work

The same shop builds three models from shared parts. With proposed purchases allowed, the desk moves five batches earlier. Two assembly overloads and one wheel shop overload clear. All batches finish by their due week in this example.

![Assembly minutes before and after scheduling, for a sample shop](docs/img/chart-leveling.svg)

The same plan becomes a buying list, dated by week.

![Proposed purchases by week, for a sample shop](docs/img/chart-spend.svg)

| | |
| --- | --- |
| **One page for the plan**<br>![Overview](docs/img/overview.png) | **Shifts, breaks and overtime**<br>![Shift calendar](docs/img/calendar.png) |
| **Orders that swing more than sales**<br>![Bullwhip](docs/img/bullwhip.png) | **Budget and margin**<br>![Financials](docs/img/financials.png) |

All figures are sample data, planned by the desk's own code. [See the full tour](docs/tour.md).

## How it works

![Demand becomes parts, supply, time and actions](docs/img/how-it-works.svg)

Forecasts and sales are broken down into parts. Stock and open orders are taken off. What is left is fitted into your lead times and shifts. [Read the details](docs/how-it-works.md).

## Get started

For the Windows desktop installation, use a local folder and an internet connection for missing dependencies. [Already running the desk?](docs/handoff.md) Verify the active database and backup first.

**Just looking?** Download and extract the desk, then double-click `Demo.cmd`. It opens [a sample bike shop](docs/install.md#try-the-sample-shop) and keeps nothing.

1. [Download the desk](https://github.com/bartytime4life/production-demand-desk/archive/refs/heads/main.zip) and extract it to a folder you will keep.
2. Double-click `setup.cmd`.
3. Choose **Create bicycle example** for a small practice desk, or **Create desk** to plan [your first product](docs/user-guide.md#set-up-your-first-product).

![Install, update and uninstall](docs/img/lifecycle.svg)

To update a ZIP installation, copy in the new program files first. In a Git checkout on `main`, `setup.cmd` attempts a fast-forward update. Run `setup.cmd` again in the same folder. To remove Windows integration while keeping records, use `uninstall.cmd`. See [Install and update](docs/install.md) and [Uninstall](docs/uninstall.md) before moving or deleting files.

On a Mac or Linux, run `node server.cjs` with Node.js 24. The installer and tray icon are for Windows.

## Part of a suite

The desk works alone. It also shares records with six other apps, so an order entered once can be planned, bought, built, shipped and invoiced.

![How the apps share records](docs/img/suite.svg)

[Download the Business Suite setup script](https://github.com/bartytime4life/Business-Central-storage-Backup/releases/latest/download/BusinessSuiteSetup.ps1), then right-click it and choose **Run with PowerShell** to install every app together. Then [connect them](docs/connect-apps.md). **Business apps**, at the top of the desk, opens each one and shows what a connection still needs. If you already use the desk on this PC, [read this first](docs/install.md#business-suite).

<a id="orders-from-sales"></a>
**Coming from Sales?** Read [Orders from Sales](docs/connect-apps.md#orders-from-sales).

## Guides

| Start | Use | Look after |
| --- | --- | --- |
| [Product tour](docs/tour.md) | [User guide](docs/user-guide.md) | [Administration](docs/administration.md) |
| [How it works](docs/how-it-works.md) | [Scheduling](docs/scheduling.md) | [Troubleshooting](docs/troubleshooting.md) |
| [Install and update](docs/install.md) | [Suppliers and deliveries](docs/deliveries.md) | [Uninstall](docs/uninstall.md) |
| [Glossary](docs/glossary.md) | [Connect your apps](docs/connect-apps.md) | [Development](docs/development.md) |

Inside the desk, choose **Help** on any page. For a shift change or PC replacement, print the [operator handoff](docs/handoff.md). For the design history and test evidence, read [Project history](docs/history.md).

## Good to know

- It runs on one PC and only answers that PC. It is not a website or a cloud service.
- Until you [turn on sign-in](docs/administration.md#sign-in-and-the-change-record), anyone who can use the PC can change the desk.
- It does not send orders to suppliers, take payments or do your accounts.
- The Business Suite installer is unsigned. Verify the release checksum before running it. See the [Windows Sandbox test report](docs/suite-validation.md) for installation, integration, recovery and removal results.


[Ask Qwen locally with Ollama](QWEN.md)
