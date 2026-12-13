# Calmer, more useful dashboard

**Why.** A large shipment made "Since you started" and "Take-home" deeply negative on every visit. That is demotivating and says little about how selling is going. The owner approved this design on 13 December 2026.

**Goals.** Daily numbers show how selling is going, when to reorder, and what ads cost. Long-term cash health stays available, one tap away.
**Non-goals.** Goals/targets, traffic data, a lead-time setting, new pages.
**Must never happen.** The lifetime or cash take-home figure is visible before Business health is opened.

## Approaches
- **Closed section on the dashboard (chosen).** No new menu item, nothing negative on view.
- Separate page: adds a ninth menu item.
- Only rename the headline: leaves the large negative on screen.

## Page order
1. Period filter, then **This period**: Profit on tea sold, Revenue, Orders, Average order
2. **To do**
3. **Stock and reorder** (new)
4. **By product**, plus Profit per tin
5. **Channels**; the Etsy card adds ad cost per Etsy order
6. **Business health**, closed on load: Since you started, Where the money went, stock value

The running-total chart is removed.

## Rules
- **Profit on tea sold** = revenue − cost of units sold − packaging − gifts − fees − ads. Shipments don't count until their tins sell. It drives the headline card, its VND line, its comparison and its trend line.
- **Take-home (cash)** keeps its current formula and shows only inside Business health.
- **Profit per tin** = product profit ÷ units, "—" with no units. It is before ads, packaging and fees not tied to an order.
- **Ad cost per Etsy order** = ads ÷ Etsy orders in the period, next to the previous period's figure. Ads with no orders reads "$12.00 on ads, no Etsy orders yet". No ads shows nothing.
- **Reorder**, per active product, independent of the period filter:
  - Pace = units sold in the last 90 days ÷ days in stock in those 90 days, dividing by at least 14 days so one early sale can't distort it. A day counts as in stock if there was stock at its start, or units arrived or sold that day. Sold-out days don't count, so a stockout doesn't look like weak demand.
  - Runs out = today + stock ÷ pace, rounded down. Order by = runs out − 25 days (deposit 17 November to arrival 12 December 2026).
  - Stock at or below zero, or an order-by date of today or earlier, reads "Now". No sales in the window reads "—" for pace and dates, unless stock is gone.
  - Shipment days use `received_on`. The stock move's timestamp is UTC midnight, which is the previous day in Texas.
- **Etsy refund ledger types** are sorted: fee credits to `fee`, the offsite ads credit to `ads`, the refunded payment and its sales tax to `ignore`. The app already drops canceled orders from sales.
