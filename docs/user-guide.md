# User guide

How to use each part of the desk. New here? Start with your first product, then follow the weekly routine.

## Set up your first product

1. Under **Start a business desk**, enter the business, the product, its unit and where it is made. Choose enough planning weeks to cover your longest supplier lead time plus the build. Twelve is the default.
2. In **Settings → Bill of materials**, add each purchased part with the quantity one product uses, its cost and its lead time in weeks.
3. In **Item policies**, set the minutes and weeks it takes to build the product, and any safety stock. An item can be renamed or removed here until it has stock, orders or sales. After that it stays, so its history keeps its name. If you stop using such a part, set it to zero on every bill of materials. The desk then marks it **Not used** and leaves it out of the plan, and you can still count its stock down or add it back.
4. In **Weekly capacity**, set the minutes your work center has each week. In **Financials**, set the hourly labor cost and the purchasing budget.
5. In **Product settings**, enter the units you expect to sell each week.
6. In **Inventory**, count what you have and post each amount in with the reason `Opening balance`.

Type money as you would write it, such as `49.99`. The smallest amount is 0.01, so for a part that costs less, use a pack as the unit. Desk configuration and the register connection still use whole hundredths, where 4999 means 49.99.

## Your week at a glance

```mermaid
flowchart LR
    A["Record last week<br>builds, receipts, sales"] --> B["Plan from<br>this week"] --> C["Read the schedule<br>and warnings"] --> D["Place orders<br>due this week"] --> E["Build, ship,<br>receive"] --> A
```

1. **Record** what finished, arrived and left.
2. In **Overview**, choose **Plan from Week N**. See [Moving to the current week](#moving-to-the-current-week).
3. **Read** the production schedule. Each late or unscheduled job shows its reason.
4. In **Purchasing**, **Prepare** the orders whose release week is now.
5. **Record** the rest of the week as it happens.

![Overview](img/overview.png)

## What each page does

1. **Settings** sets weekly forecasts, strategy, engineering approval, lead times, safety quantities, minutes and capacity. Advanced JSON supports extra BOM levels, cost rates and changing the finished output. Reference components by name. The starter input is illustrative. Set stocked to false for services completed without inventory. Production and distribution templates start with stock tracking. Change the template values to match the business.
2. **Inventory** records opening balances, issues, completions and transfers. All locations count as available. **Record a build** adds finished units and takes their parts out of stock at the same location in one step. If a part is short, nothing is posted. It does not take out parts kept in Purchasing Manager, so record their use there. Unlock a locked production order once its output is recorded. Fulfilling a sale never uses up parts.
3. **Purchasing** lets you register suppliers and prepare internal orders from MRP recommendations. Review the price, placement and arrival weeks, especially overdue suggestions. Only the remaining open quantity counts as inbound. Receiving posts stock immediately. Closing an order preserves prior receipts. No vendor message is sent.
4. **Sales & POS** records gross sales. Fulfill partially or fully to consume remaining demand and, for stocked outputs, finished goods at a specific location. For an immediate retail sale, record fulfillment as well. Use **Change a sale** to cancel open units, record a return or correct a mistake. See [Changing a sale](#changing-a-sale). The adapter accepts new bookings only. Automatic checkout deductions are outside this version.
5. **Overview** recalculates after changes. **Weekly planner** opens a simulation snapshot of the current desk. Return to Operations to change the saved plan.

## Check parts before recording a build

In **Inventory → Record a build**, choose the item, location and completed quantity. The desk shows how many units the parts at that location can cover, each part's required quantity and the balance or shortage. Incoming orders and stock at other locations do not count. Use **Transfer stock** first if you moved parts between locations.

For example, if each lamp uses four screws and Main holds ten, entering three lamps shows a shortage of two screws. **Use 2** fills in the smaller batch without posting anything. Check the quantity against what you actually made, then choose **Record build**. The desk rechecks local stock before posting all the movements together.

- An engineer-to-order product needs approval in **Settings → Product settings**. A shared subassembly can still be built for another product that is clear to proceed.
- For parts managed by Purchasing Manager, check the reported free stock and record usage there. These parts stay outside the local limit. The preview does not reserve parts or check shift capacity.

![Checking parts for a build](img/build.png)

## Changing a sale

Each change needs a reason and appears under **Sale changes**. Demand, purchasing proposals, revenue and margin recalculate immediately. No payment is refunded and nothing is sent to a register.

- **Cancel open units** removes units that have not been fulfilled. Fulfilled units stay on the sale.
- **Return fulfilled units** reverses a fulfillment and puts stocked products back at the chosen location. If the sale went out in several batches, choose the shipment and line under **Fulfillment source**, or **Manual fulfillment** for units recorded separately with **Fulfill**. Each choice shows how many units are still out. Record one return per source. Choose **Refunded** to take the units off the sale or **Still owed to customer** to reopen them as demand. A manual return adds all units to usable stock, so post a stock movement out for damaged ones.
- **Correct a mistake** changes the product, week, units or price. Units cannot go below the fulfilled quantity. Return fulfilled units before changing the product.

A register can safely resend the original receipt after a change. It is still recognized as a duplicate and does not undo the change.

## Moving to the current week

The plan starts from the desk's current week, which is Week 1 on new and existing desks. When your planning calendar passes that week, **Overview** shows a **Plan from Week N** button. You can also set it under **Settings → Current week**, including moving it back. It never changes on its own.

1. Record finished output, material issues, receipts and fulfilled sales from past weeks. Unlock production orders that have finished. The desk will not move forward while a locked order's finish week is in the past.
2. Select **Plan from Week N**. New production and purchases can then start only in that week or later.

Unfilled orders keep their original due week and show as late. Unsold forecast from past weeks lapses in the calculation, but your saved forecast is kept. Open purchase orders that are overdue are expected in the current week and listed in Overview until you receive, update or cancel them. A locked order that has started but not finished keeps its planned output, and its parts are treated as already issued. Post those issues in Inventory. The whole current week counts as available, even midweek.

If the calendar has passed the end of the horizon, extend the horizon first. Week 1 and all past records stay in place.

## Plan a product family

1. In Settings, resize the horizon. Extra weeks start at zero. To shorten it, first clear any later forecasts. The desk prevents shortening past recorded sales or purchases. This resizes the current period without rolling the start date forward.
2. Select the product whose inputs you want to reuse. Under **Add product**, choose a unique name, unit, fulfillment mode, strategy and work center. The form copies material quantities as defaults. Adjust them before adding. A service can have zero material requirements.
3. Select the new product under **Product settings**, enter weekly forecasts, then save. Use **Bill of materials** to change consumption or introduce purchased items. Use one item name for the same physical component across products. Use separate names for different components. In advanced settings, each products entry must match a made item in items. Use separate subassembly records for intermediate goods.
4. In Overview, compare open orders and builds by product. Inspect shared work-center loads and overloads by start week. Open Weekly planner to simulate demand for individual products while keeping all other products in the calculation. The selected product controls demand and the master schedule. The material and capacity tables always cover the whole desk.

For example, 60 kits using two fasteners and 30 larger kits using three require 210 fasteners. With 40 available and 90 due in time, a purchase proposal covers 80. If assembly takes 10 and 20 minutes respectively, the orders need 1,200 minutes. With a weekly limit of 1,000 minutes and sufficient parts, the scheduler can move ten larger kits to the previous week. It then recalculates purchase dates and quantities against the new starts.

## Bullwhip and Financials

**Bullwhip** converts sales of each product to component quantities using its full BOM, then sums those quantities by week. The ratio divides variance of net PO quantities in placement weeks by variance of that combined demand. Cancelled quantities are excluded. Set the last observed week to exclude future weeks. If sales are constant, the ratio is undefined and changing orders trigger review. This short diagnostic cannot distinguish batching, lead times or seasonal effects.

**Financials** values inventory and booked units at current standard material costs plus processing minutes at the configured hourly rate. The purchase budget subtracts received and open PO amounts at PO prices and new purchase proposals at standard cost. Labor appears separately. Unit fulfillment is fulfilled quantity divided by booked quantity. Capacity uses only center-weeks with load. Calculations are planning estimates, exclude tax and overhead, and do not post accounting entries.

![Bullwhip page](img/bullwhip.png)

## Weekly planner

Open [the weekly planner](../planning.html) directly. Select **1,000 due Week 4** to see assembly start in Week 3 and the purchase proposal for 2,000 wheels in Week 1. The four-week preset exposes missing earlier supply. Switch to Review only to see which original releases would have fallen before Week 1.

The presets set both forecast and confirmed orders to the same quantities. Reduce confirmed orders to compare strategies. Make-to-stock consumes forecasts within each week. Make-to-order uses confirmed demand. Assemble-to-order uses forecast component demand as a floor. Engineer-to-order requires approval per product. Keep independent sales forecasts separate from upstream replenishment orders to avoid counting demand twice.

Edit the JSON in the planner for other products. Each made item has a work center, processing minutes per unit and optional parts keyed by item name. Purchased parts omit the center. Enter stock once, receipts in the week available, and an optional safety floor. Shared parts are netted after all parent requirements are accumulated. Opening stock is assumed available against overdue needs. Safety targets may trigger proposals even in quiet weeks.

The standalone example starts with a single SKU and a configurable horizon. Launch the planner from a desk to include its whole catalog. Changes in the simulation never write to the operations ledger.

![Weekly planner](img/planner.png)
