# Connect your apps

The desk works alone. With the other apps on the same PC, an order entered once can be planned, bought, built, shipped and invoiced without being typed again.

![How the apps share records](img/suite.svg)

## The life of an order

```mermaid
sequenceDiagram
    participant S as Sales
    participant D as Production Demand Desk
    participant P as Purchasing Manager
    participant H as Shipping & Receiving
    participant L as Ledger
    S->>D: Confirmed order SO-1001
    Note over D: Sale DS-0001<br>Parts needed MR-0001
    D->>P: Parts to buy
    P->>D: Stock, open orders and costs
    Note over D: Plan and record the build
    D->>H: Sale ready to ship
    H->>D: Shipped. Stock goes down once
    D->>L: Agreed prices
    H->>L: What was shipped
    Note over L: Invoice
```

[Operations](https://github.com/bartytime4life/Operations) and [Workflow](https://github.com/bartytime4life/Workflow) only read the shared files. Operations compares records and points out what does not match. Workflow turns them into tasks for the team.

## What each app shares

The desk plans production. Each of the other apps does its own part, and they share an order mostly through files in one [shared data folder](administration.md#shared-data-folder). The desk also works alone.

| App | Gives the desk | Gets from the desk |
| --- | --- | --- |
| [Sales](https://github.com/bartytime4life/Sales) | Confirmed orders, through the [register connection](#orders-from-sales) | Which `DS-` number each line has, and how much is fulfilled |
| [Purchasing Manager](https://github.com/bartytime4life/purchasing-manager) | [Stock, open orders, costs and vendor names](#stock-and-orders-from-purchasing-manager) for purchased parts | Material requirements to buy |
| [Shipping & Receiving](https://github.com/bartytime4life/bartytime4life-Shipping---Receiving) | [Shipments and returns](#shipments-from-shipping--receiving) | Sales to ship, with customer and address |
| [Ledger](https://github.com/bartytime4life/Accounting) | The customer list and a [purchasing budget](#budget-from-ledger) | Agreed prices, for invoices |
| [Operations](https://github.com/bartytime4life/Operations) | Nothing. It only checks the shared files | Sales and requirements to compare with the other apps |
| [Workflow](https://github.com/bartytime4life/Workflow) | Reads the shared files without changing the plan | Shared records for team tasks |

These apps belong to the suite but share nothing with the desk directly. Each keeps its own records.

| App | How it fits |
| --- | --- |
| [Maintenance](https://github.com/bartytime4life/Maintenance) | Machines and repairs. It can send the desk's planner a task through Workflow, and link a work order to a `DS-` number. When a machine is down, change its hours in **Shift calendar** yourself |
| [Compliance & Safety](https://github.com/bartytime4life/compliance-safety) | Inspections and incidents. Its tasks go to Workflow |
| [Continuing Education & Training](https://github.com/bartytime4life/Continuing-Education-Training) | Courses and renewals |
| [Payroll](https://github.com/bartytime4life/Payroll) | Hours and pay. The desk's labor rates are planning estimates and are not read from it |
| [Employee Portal](https://github.com/bartytime4life/Employee-portal) | News, forms and questions |

[Central Storage Backup](https://github.com/bartytime4life/Business-Central-storage-Backup) handles installation and archives separately from this order flow. Use the [handoff checklist](handoff.md#verify-a-suite-handoff) to verify each connection.

To connect them, set up the desk in this order. Sales has [a guide to the other apps' settings](https://github.com/bartytime4life/Sales/blob/main/docs/companions.md).

1. Set `DESK_DATA_ROOT` to the shared data folder, with its `site.json`.
2. Save the Week 1 Monday, and match item IDs with Purchasing Manager.
3. Turn on [export files](#export-files-for-purchasing-manager-and-ledger). This choice of desk is permanent.
4. In **Purchasing**, choose **Use Purchasing Manager**.
5. [Connect Sales](#orders-from-sales).

### Check that it works

- **Business apps**, at the top of the desk, shows a check mark for each connection that is ready on the desk's side. It cannot see the other app's settings.
- **Settings → Export files** in the desk shows that publishing is on and has no problem.
- **Purchasing** in the desk says that it uses Purchasing Manager.
- A test order sent from Sales appears in **Sales & POS** with its order number.
- Operations lists the desk's records.

## Open the other apps

Choose **Business apps** at the top of the desk. It lists every app, says which ones are running on this computer and shows what a connection still needs.

An app is expected at its usual address, such as `http://127.0.0.1:4360` for Sales. If one is somewhere else, save its address as a Windows user variable and choose **Restart desk**. See [the variables](administration.md#settings-outside-the-desk).

## Prepare the shared data folder

The apps meet in one folder on the PC's own disk. See [Shared data folder](administration.md#shared-data-folder) for how to choose it and move an existing desk into it.

## Orders from Sales

1. Set `DESK_POS_TOKEN` to the same private value for the desk and for Sales, then restart both. On Windows, save it as a user variable.
2. In Sales, set `SALES_DESK_ID` to this desk's ID, shown after its name in the desk list. It must be the desk that has export files turned on, or Sales cannot follow the order.
3. Use the same product names in Sales as here.

**Send to Desk** in Sales books each line as a sale. **Sales & POS** lists it under the channel `Sales` with its order number, such as `SO-1001 line 2`. A due date must fall inside the planning weeks.

After that, make changes here. Sales does not send a changed order again. It marks the order for review when the units, price, date or customer differ. The customer order stays as Sales set it, because Sales, Shipping & Receiving and Operations find the order by it.

## Shared IDs and dates

The desk gives its records permanent IDs so Purchasing Manager and Ledger can refer to them. The formats come from the [alignment spec](alignment/README.md). [Export files](#export-files-for-purchasing-manager-and-ledger) share the records with them, and the desk can [read stock and orders from Purchasing Manager](#stock-and-orders-from-purchasing-manager).

| ID | Given to | Where you see it |
| --- | --- | --- |
| Item ID, such as `WHEEL` | Every item. Made from the name at first, up to 20 capital letters, numbers, hyphens or underscores | Inventory. Change it under **Settings → Item policies** to match the SKU in Purchasing Manager |
| `DS-0001` | Each sale, and each product and week with a forecast | **Sales & POS**, for sales |
| `MR-0001` | Each purchased item and the week it is needed | **Purchasing → Purchase proposals** |

A number is never given to a different record, even after a cancellation or a restore. A material requirement keeps its number when its quantity changes. If the need moves to another week, that week gets its own number and the old one is marked covered or cancelled. If the need returns to the same week, its number returns too.

Weeks appear with the date of their Monday, which is how they will be shared. A desk without a Week 1 Monday keeps working and asks for one in Overview. Once set, the Monday can be changed but not removed. Existing desks get their IDs when the updated server first starts, after the usual startup backup.

## Stock and orders from Purchasing Manager

If Purchasing Manager runs on the same computer, the desk can plan with the stock, purchase orders and costs kept there. Both apps need the same [shared data folder](administration.md#shared-data-folder) with a `site.json`. The desk only reads Purchasing Manager's files.

1. Under **Settings → Item policies**, give each purchased item the same item ID as in Purchasing Manager. Items are matched by ID, never by name.
2. Open **Purchasing** and choose **Use Purchasing Manager**. One desk can do this at a time.

For every purchased item that matches, its free stock, open orders and cost then replace the desk's own. New files are picked up within 15 seconds.

- Free stock leaves out hold bins and lots that are held or expired. Issued, in transit and partly received orders count as incoming from their due date. Drafts and orders awaiting approval or issue are listed but not counted.
- Stock movements, orders and receipts for these items are refused in the desk. Record them in Purchasing Manager, including parts used in production.
- What the desk recorded for them earlier is kept but not counted, so enter any order you still expect in Purchasing Manager. Purchases received there count toward the desk's budget if they were due in Week 1 or later.
- An item with no cost in Purchasing Manager keeps the cost set in the desk. Lead time and safety stock are always set in the desk.
- To use another part, choose it under **Settings → Bill of materials → From Purchasing Manager**. Its ID, name and cost are filled in. For a part the desk still orders itself, **New purchase order** lists Purchasing Manager's active vendors, so you do not add them first. A vendor joins the desk's suppliers with its first order. **Purchasing → Suppliers** shows each supplier's vendor number, or says it is not an active vendor there.
- Finished products, subassemblies and items without a match keep using the desk's own records.
- Bullwhip is not measured for these items, because the shared files do not say when an order was placed.

If a file is missing or was altered, the desk keeps the last figures it could trust and says so in Overview and Purchasing. **Stop using Purchasing Manager** returns to the desk's own records and keeps the latest costs.

## Export files for Purchasing Manager and Ledger

The desk can publish its demand and material requirements as files that Purchasing Manager, Shipping & Receiving and Ledger read. It is off until you turn it on. Purchasing Manager lists the open material requirements under **Requisitions**, where they become purchase requests. Shipping & Receiving [ships the sales](#shipments-from-shipping--receiving), and Ledger uses their prices for invoices.

1. Set up the [shared data folder](administration.md#shared-data-folder) and put a `site.json` in it. Copy [the example](alignment/site.example.json) and change the site, name, currency and time zone. The desk's currency and time zone must match.
2. In **Settings → Export files**, a site admin selects **Turn on**. One desk can publish for a site, and it cannot be switched later, because two desks would use the same `DS-` and `MR-` numbers.

After that, saved changes are published within a minute, or right away with **Publish now**. The files are in `outbox\desk` inside the shared data folder. The format is set by the [alignment spec](alignment/outbox.md).

| Record | Status |
| --- | --- |
| Sale | `confirmed`, `fulfilled` when every unit is out, or `cancelled` |
| Forecast | `draft` while it is only a forecast, `fulfilled` when sales reach it, or `cancelled` when it is removed or its week passes |
| Material requirement | `open`, `covered` by stock and purchase orders, or `cancelled` |

A sale or forecast that still has something to build lists it in `builds`: the quantity, and the Mondays of the weeks it should start and be ready. Finished stock above the safety level goes to the earliest demand first. Units the plan has no room for, or that are on engineering hold, have no dates. The list goes away once the finished units are recorded. Builds that only refill safety stock, and subassemblies, are not listed. Workflow turns the lists into tasks for the planner.

Each requirement says in `stock_from` whose stock and orders were already subtracted: `purchasing` when the desk [uses Purchasing Manager's](#stock-and-orders-from-purchasing-manager), otherwise `desk`. It lists the `DS-` numbers it is for. The list is empty when only safety stock or a locked production order needs the item. Every version names the account that made the change. It says `desk` for changes made without a signed-in person, such as register sales.

Published files are never edited. A correction is a new version of the record in a later file. Before publishing, the desk checks each existing batch's size and SHA-256 checksum against the database. If a batch changed or the folder contains an unknown batch, publishing stops and pending records stay queued. **Overview** and **Settings** identify the problem. Saving in the desk still works.

If a batch was damaged, move that file outside the export folder for review and choose **Publish now**. The desk rebuilds missing batches from its records. For an unknown batch, check that the database and export folder belong together before moving any files. When you copy an older `desk.sqlite` back by hand, also put back the `outbox\desk` folder from the same time.

## Shipments from Shipping & Receiving

[Shipping & Receiving](https://github.com/bartytime4life/bartytime4life-Shipping---Receiving) can ship the sales of the desk that has [export files](#export-files-for-purchasing-manager-and-ledger) turned on. Both apps need the same [shared data folder](administration.md#shared-data-folder). The desk only reads the other app's files.

1. In **Sales & POS**, give a sale its customer, address and customer order when you record it, or later under **Customer and delivery**. All are optional. Sales with the same customer and customer order are packed together, so a new customer or address applies to every open line of that order. The list of customers comes from Ledger when an owner shares it there.
2. The sale shows in Shipping & Receiving within a minute. A sale can leave in several shipments.
3. When a shipment leaves, the desk counts its units as fulfilled and takes them out of stock, once. **People & changes** lists this under Shipping & Receiving.

If several locations have enough stock, no location has enough, or someone used **Fulfill** separately on the sale, the shipment waits for review in **Sales & POS**. Review cards appear while the page is open. If you are editing a form, finish your edits and reopen **Sales & POS** when the notice appears.

- Choose **Count shipment** for additional goods that left. This records the fulfillment and takes stocked goods from inventory.
- Choose **Already recorded here** only when someone used **Fulfill** for those same goods. Each line must have enough manual units on that sale and product. The desk links them once and leaves stock unchanged. A partial match keeps the whole shipment waiting.
- If an earlier confirmation matched zero units, the desk withholds that shipment number from the affected sale's next export until you reconcile it. Check the movement history before choosing either action. Already matched lines stay counted.

Cancelling a shipment puts only its outstanding units back where they came from. For example, if four bikes came back and six more went out on a second shipment, cancelling the first shipment leaves six fulfilled. A shipment marked **Already recorded here** leaves stock and fulfillment unchanged when cancelled.

When a customer sends goods back, **Sales & POS** shows a **Customer return** card with the original shipment and line. Check these against the goods, choose whether the units are refunded or still owed, and select where the good ones go. All returned units count against that line, including damaged units. Only good units go back into stock. Units still owed can ship again. Choose **Already recorded here** if someone used **Return fulfilled units** for the same goods. It checks that the original shipment line has enough manually returned units that have not already been matched.

If Shipping & Receiving cancels both a return and its shipment, the desk tries to undo the return first. If replacements have already left or the returned stock is unavailable, both changes wait. Check the sale, movement history and physical stock before correcting the return. Use **Corrected by hand** only after reconciling the figures. It closes that record without moving stock. The desk then retries the shipment cancellation.

Older desks may have returns without shipment numbers. When the desk cannot tell which units came back, the cancelled shipment stays in **Sales & POS** for review. Compare **Sale changes** with the original shipping records. Use **Earlier fulfillment** to return only the units that still need correcting, then close the cancelled shipment with **Corrected by hand**.

## Budget from Ledger

If [Ledger](https://github.com/bartytime4life/Accounting) shares budgets in the same [shared data folder](administration.md#shared-data-folder), choose one under **Financials → Purchasing budget → Use Ledger's budget**. The amount then follows Ledger within 15 seconds and can't be changed in the desk. In Ledger, tick **Share with Production Demand Desk and the other apps** on the budget first.

- Choose the budget for the account your parts are billed to. Each budget can be used by one desk.
- The desk compares it with everything it counts from Week 1 on, and says so when the budget starts later than that. When the period ends, choose the next budget.
- If Ledger stops sharing the budget or its files can't be read, the desk keeps the last amount and says so in Overview and Financials. **Stop using Ledger's budget** keeps the amount and lets you change it here.

## Connect your own register

Set DESK_POS_TOKEN to a private random value in the server process environment before launch to enable ingestion. Leave it unset to disable the endpoint. A trusted local adapter can POST JSON to `http://127.0.0.1:4387/api/pos` with `Authorization: Bearer <token>` and `Content-Type: application/json`. Map one sale line per request. For example, for the bicycle desk use

```json
{"id":"bikes","action":{"source":"Register 1","id":"receipt-47-line-1","item":"Bicycle","qty":2,"price":25000,"week":4}}
```

The outer ID selects the desk. The item must match a product name. Use a distinct line ID for every product on a receipt. Week is a number from 1 through the configured horizon used for both demand and sales monitoring. A register that does not know week numbers can send `"date":"2026-03-25"` instead, and the desk finds the week. This needs a Week 1 Monday. Price is per unit in hundredths of the configured currency. Repeating an identical source and ID returns duplicate without increasing demand. A conflicting payload is rejected. Open dashboards reload on server events. When a form is being edited, a notice protects edits and the server rejects stale writes. Reload before retrying. No specific POS vendor credentials or cloud webhook are included.
