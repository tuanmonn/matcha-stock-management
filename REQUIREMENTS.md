# Matcha Stock & Profit App: Requirements

Nov 5, 2026 · @Tuanmon

Copy of the [live requirements document](https://claude.ai/artifact/TaFBwsKuvXB2z7tnaUfBA1), saved on 5 November 2026.

## Purpose and success

The app answers one question each day: is the matcha business making a profit, and is there enough sellable stock? It replaces texts and Google Sheets for two people. Etsy quantities are still updated by hand for now.

| Goal | How we will know it works |
| --- | --- |
| Stock is always trustworthy | The app count matches the shelf and Etsy, and any mismatch is flagged |
| Store sales are effortless | Your friend records a sale on a phone without help or a text to you |
| Profit is clear | The monthly profit matches a hand check against Etsy statements and your cost records |
| Nothing expires unnoticed | Alerts arrive 3, 2 and 1 months before expiry, and at about 3 units left |

## Users and jobs to be done

Two people use the app, and both can see everything, including costs and profit.

| User | Main device | Jobs to be done |
| --- | --- | --- |
| Owner (you) | Computer, checked daily | Set up products. Record shipments and costs. Log expenses. Spot stock mismatches. See whether the business is profitable. |
| Friend (US, holds the stock) | Phone | Record store sales quickly. Check how much stock is left. |

Etsy order packing stays outside the app: you tell your friend about each order, and your friend packs it.

## Functional requirements

There are 29 requirements: 22 Must, 4 Should and 3 Won't for now (FR-07, FR-08 and FR-25, in the backlog), plus FR-23, removed on 13 December 2026, prioritized with MoSCoW. Update the Status column as work moves from Locked to Verified. You approved FR-04 and FR-06's 15-second target on 5 November 2026.

| ID | Area | Requirement | Priority | Acceptance check | Status |
| --- | --- | --- | --- | --- | --- |
| FR-01 | Products | Add and edit a SKU with name, grams, can or bag, details, expiry date and agreed store price | Must | All 5 current SKUs can be entered and edited | Locked |
| FR-02 | Stock | Show one current stock count per SKU, which is the source of truth | Must | Every sale, shipment and correction changes the count and can be traced | Locked |
| FR-03 | Stock | Record a shipment with vendor cost, freight, units per SKU and expiry dates | Must | Saving a shipment raises stock and updates unit cost | Locked |
| FR-04 | Stock | Correct stock by hand with a reason, such as damage or a recount | Should | The correction and its reason appear in the SKU's history | Locked |
| FR-05 | Etsy sync | Import Etsy sales automatically and lower stock | Must | A paid order lowers stock with no typing | Locked |
| FR-06 | Store sales | Let your friend enter a sale on a phone: SKU and quantity, with today's date and an editable agreed price filled in | Must | Your friend completes a sale one-handed, unaided, in about 15 seconds | Locked |
| FR-07 | Etsy sync | Lower the Etsy listing quantity automatically after a store sale | Won't for now (backlog) | Etsy shows the lower quantity shortly after saving | Locked |
| FR-08 | Etsy sync | Raise the Etsy quantity when a shipment is recorded, so you enter it once | Won't for now (backlog) | Etsy shows the higher quantity shortly after saving | Locked |
| FR-09 | Etsy sync | Flag any mismatch between app stock and Etsy quantity | Must | A quantity changed directly on Etsy gets flagged | Locked |
| FR-10 | Etsy sync | Remove a canceled Etsy order's sales from revenue and profit, and return its units to stock automatically | Must | A canceled test order disappears from Sales and its units come back to stock | Locked |
| FR-11 | Costs | Log bulk packaging and gift purchases as expenses on the purchase date | Must | Each expense appears in that month's profit | Locked |
| FR-12 | Costs | Pull Etsy fees and ads automatically, as accurately as Etsy's data allows | Must | One month's total reconciles to the Etsy statement, with any gap shown | Locked |
| FR-13 | Costs | Calculate average unit cost per SKU from vendor price and freight, with shared freight split by weight | Must | A sample shipment matches a hand calculation | Locked |
| FR-14 | Reports | Lead with profit on tea sold (revenue minus cost of units sold, packaging, gifts, fees and ads), then revenue, orders and average order; SKU and channel profit stay revenue minus cost of units sold. Cash take-home (revenue minus all money spent, shipments received in full) and "Since you started" move to a closed Business health section | Must | One month's numbers match a hand check, a shipment received doesn't change profit on tea sold until its tins sell, and take-home still counts it in full | Locked |
| FR-15 | Reports | Split results by Etsy vs store, and by SKU | Must | Etsy and store add up to the total; SKU results show profit before shared costs | Locked |
| FR-16 | Reports | Compare the selected date range with the period just before it, of the same length (month to date compares with the same days last month) | Must | On 10 November it compares 1–10 November with 1–10 October | Locked |
| FR-17 | Reports | Show all reports in USD and VND at one exchange rate you set for the year | Must | Changing the rate updates VND and USD conversions consistently | Locked |
| FR-18 | History | Let you enter past monthly totals per SKU by hand (units, revenue, orders), without changing today's stock or Etsy quantities | Must | Past totals appear in past-month reports only; months entered as totals show the full month, not a same-days comparison | Locked |
| FR-19 | Alerts | Show warnings in the app at 3, 2 and 1 months before expiry, and at about 3 units left | Must | Test dates and low stock each trigger the right warning | Locked |
| FR-20 | Alerts | Send the same warnings through Telegram, once per threshold | Should | Test alerts arrive in Telegram with no duplicates | Locked |
| FR-21 | Alerts | With mixed expiry dates, base alerts on the earliest date on hand, which clears when you remove that date or the SKU reaches zero | Must | Removing a date moves alerts to the next date | Locked |
| FR-22 | Access | Give both users full access to all screens | Must | Both can reach every screen with the same link | Locked |
| FR-23 | Reports | Removed on 13 December 2026: the running-total line chart of shop take-home | Removed | None | Removed |
| FR-24 | Reports | Filter the dashboard by this week, this month or a custom date range; every number, chart and table on the page follows the filter | Must | Choosing 1–15 Oct shows only those days, compared with 16–30 Sep | Locked |
| FR-25 | Etsy sync | Remove refunded sales from revenue and profit; return units to stock only after you confirm they are sellable | Won't for now (backlog) | A test refund changes profit, and stock changes only after confirming | Locked |
| FR-26 | History | Show an Activity page listing every recorded change (Etsy syncs and what they added, sales, Etsy fees and ads, corrections, expenses, shipments, transfers) with the time it was recorded, in the viewer's time zone. The dashboard shows the store date and the last Etsy sync | Should | After a sync or a new sale, the Activity page shows it and the dashboard names the last sync | Locked |
| FR-27 | Alerts | Send a Telegram message for each new Etsy sale (items, total, stock left) and each canceled Etsy order, once per order | Should | A test message arrives after linking in Settings; a repeated Etsy notice sends nothing | Locked |
| FR-28 | Shopify sync | Import paid Shopify orders as Shopify-channel sales (a cancelled order returns its stock), count Shopify Payments fees, and set Shopify's stock for each SKU to the app's stock after every stock change on any channel | Must | A paid order appears once with its fees; a sale on another channel lowers the Shopify quantity | Built, not yet connected |
| FR-29 | Reports | Show per product when stock runs out and the date to order by, from the last 90 days of sales (skipping sold-out days) and a 25-day lead time | Must | A product selling 0.5 a day with 30 left shows about 60 days to run out and an order-by date 25 days earlier; negative stock shows Now | Locked |
| FR-30 | Reports | Show ad cost per Etsy order for the period, beside the previous period's | Must | $12 of ads over 3 Etsy orders shows $4.00 per order; ads with no orders say so in words | Locked |

## Business rules

Profit is revenue minus the cost of goods sold, expenses, Etsy fees and ads. These rules fix how each number is calculated.

```latex
\text{Profit} = \text{Revenue} - \text{Cost of goods sold} - \text{Packaging and gifts} - \text{Etsy fees} - \text{Etsy ads}
```

| Rule | Definition |
| --- | --- |
| Unit cost | Vendor price plus allocated freight, averaged per SKU across shipments. Sales are not traced to a specific shipment. |
| Shared freight | Split across the SKUs in a shipment by total product weight (grams × units). |
| Packaging and gifts | Counted in full in the month of purchase, so profit dips in months you restock them. Store orders don't use them. |
| Etsy fees and ads | Taken from Etsy's records. Ads and packaging are subtracted from shop profit only and are not split across SKUs. |
| Store sales | Revenue is the sale price entered. No Etsy fees apply. |
| Margin | Profit divided by revenue. |
| Comparison period | A week runs Monday to today, against the same days last week. A month runs the 1st to today, against the same days last month. A custom range compares with the same number of days just before it. |
| Exchange rate | One USD–VND rate for the whole year, used for every conversion. |
| Cancellations | A canceled Etsy order is removed from sales and its units go back to stock automatically, because it never shipped (FR-10). A store or Instagram sale is canceled by deleting it on the Sales page. |
| Refunds | Backlog (FR-25). A refunded Etsy order still counts as a sale; fix stock with a correction (FR-04). |
| Low stock | About 3 units left for a SKU. |
| Expiry alerts | 3, 2 and 1 months before expiry, using the earliest date on hand. |
| Buyer shipping | The buyer pays shipping at checkout, on top of the product price. Shipping charges and Etsy label costs are left out of revenue, expenses and profit. Freight from Japan stays in unit cost. |
| Sale date | US time, at the store's location, decides the day and month a sale counts in. |

## Quality requirements and constraints

The app must be easier than Google Sheets, with sales entry designed for phones and everything else designed for a computer browser.

| ID | Requirement | Acceptance check |
| --- | --- | --- |
| NFR-01 | Sales entry works well on a phone browser, with large buttons and no sideways scrolling | Tested at phone width, then by your friend on a real phone |
| NFR-02 | Stock and report screens are designed for a computer browser | All reports readable on a laptop screen with no extra tools |
| NFR-03 | Web-based, with nothing to install | Opens from a link on both devices |
| NFR-04 | Simple and plain; looks don't matter | Your friend needs no training |
| NFR-05 | No login, per your decision (see risk R2) | Both users reach the app directly from the link |
| NFR-06 | Hosted on Vercel's free plan (see risk R1) | Hosting choice recorded in the decision log |
| NFR-07 | Runs without your devices being on | Etsy sales import and alerts work while your computer is off |

## Out of scope

These stay out for now and need a change-log entry to come back in. Backlog to revisit: refunds (FR-25), and pushing quantities to Etsy (FR-07, FR-08).

- Payments to your friend, any store cut, and passing store money to you
- Storage costs, taxes, samples, and write-offs for damaged or expired products
- A point-of-sale system at the store
- Showing Etsy orders to your friend for packing
- Choosing which units ship first by expiry date
- Tracking profit by individual shipment

## Risks and open questions

Two risks affect your decisions now: Vercel's free plan appears not to allow this use, and an app with no login is open to anyone who gets the link.

| ID | Risk | Impact | Proposed response |
| --- | --- | --- | --- |
| R1 | [Vercel's Hobby plan](https://vercel.com/docs/limits/fair-use-guidelines) is limited to non-commercial personal use, and its definition covers any deployment used for financial gain. It doesn't name internal tools, so this is my reading. | Running on it may break Vercel's rules | Owner accepted this risk and chose the free plan. Fallback: [Pro at $20 a month](https://vercel.com/pricing) |
| R2 | With no login, anyone with the link can see costs and profit, and enter or change records | Wrong stock, exposed finances | Keep no login but use a long private link, and record every change. Owner chose this over a shared passcode and accepted the risk. |
| R3 | [Etsy API approval](https://github.com/etsy/open-api/discussions/1607) is uncertain, and developers report long waits and denials | No automatic Etsy sync until approved | Apply first. Fall back to file uploads and manual Etsy updates. |
| R4 | Etsy's fee types aren't listed in the pages I could read, and developers report entries not tied to orders | Fees could be miscategorized, and SKU profit partly estimated | Check real shop data before finalizing, then reconcile to one Etsy statement |
| R5 | An Etsy order and a store sale can take the last unit at almost the same time | Occasional oversell | You update Etsy by hand after each store sale; the daily check flags any gap, and negative stock is flagged |
| R6 | [Hobby scheduled jobs](https://vercel.com/docs/cron-jobs/usage-and-pricing) run once a day, within an hour of the set time. [Etsy's refresh token lasts 90 days](https://developer.etsy.com/documentation/essentials/authentication). | Daily checks only on Hobby | Use [Etsy's order events](https://developer.etsy.com/documentation/essentials/webhooks) for live sales and a daily job for alerts and mismatch checks |
| R7 | [Neon's free database](https://neon.com/pricing) limits usage (1 GB of storage, 100 compute hours a month per project), and its terms weren't checked for commercial use | Database could pause or block writes | Expected use is small. Check the terms and offer a data export. |

**Open questions**

- [x] Q1 Hosting: decided. Use Vercel's free plan, accepting risk R1.
- [x] Q2 Access: decided. Long private link only, with no passcode, accepting risk R2.
- [x] Q3 Postage: decided. Buyers pay shipping at checkout, so shipping charges and label costs stay out of revenue, expenses and profit.
- [x] Q4 SKU profit: decided. Don't split shared costs; SKU results show profit before ads and packaging.
- [x] Q5 Month boundary: decided. US time decides the day a sale counts. Still needed: the store's state, to set the exact time zone.
- [x] Q6 Stock corrections: decided. FR-04 and the 15-second target in FR-06 are approved.

**Sources** (read on 5 November 2026)

[Vercel fair use](https://vercel.com/docs/limits/fair-use-guidelines), [Vercel Hobby plan](https://vercel.com/docs/plans/hobby), [Vercel pricing](https://vercel.com/pricing), [Vercel cron limits](https://vercel.com/docs/cron-jobs/usage-and-pricing), [Vercel deployment protection](https://vercel.com/docs/deployment-protection), [Neon pricing](https://neon.com/pricing), [Etsy authentication](https://developer.etsy.com/documentation/essentials/authentication), [Etsy listings tutorial](https://developer.etsy.com/documentation/tutorials/listings), [Etsy webhooks](https://developer.etsy.com/documentation/essentials/webhooks), [Etsy payments tutorial](https://developer.etsy.com/documentation/tutorials/payments), [Etsy app key notice](https://github.com/etsy/open-api/discussions/1607), [Etsy reply on app tiers](https://github.com/etsy/open-api/discussions/1657).

## Decision and change log

Any change to a locked requirement gets a row here, newest first.

| Date | Decision | Made by |
| --- | --- | --- |
| 13 Dec 2026 | The dashboard gets calmer: profit on tea sold leads, and cash take-home, "Since you started" and "Where the money went" move into a closed Business health section (FR-14), because a large shipment kept the old headline deeply negative. The running-total chart is removed (FR-23). Added reorder dates (FR-29) and ad cost per Etsy order (FR-30). Etsy refund ledger types are sorted into fees, ads or ignored. | Owner |
| 24 Nov 2026 | Shop profit now subtracts all money spent (shipments received in full) instead of the cost of units sold, so stock bought but unsold lowers take-home (FR-14). "Where the money went" became a table, and the trend chart became a running total since the start with shipment days marked (FR-23). SKU and channel profit are unchanged. | Owner |
| 3 Dec 2026 | The Shopify shop becomes a fourth channel (FR-28). The app is the single source of truth and pushes stock to Shopify. Pushing stock to Etsy stays as step 2 (FR-07/08). | Owner |
| 19 Nov 2026 | Added an Activity page and a store-date and last-sync line on the dashboard (FR-26), because numbers changed during the day with no visible cause. The daily Etsy sync moved to about 13:15 Vietnam time, just after Texas midnight. A full change log of edits and deletes was declined for now. Telegram messages for each Etsy sale and cancellation added (FR-27), because the owner has no Etsy app access. | Owner |
| 15 Nov 2026 | Cancellations come out of the backlog: a canceled Etsy order returns its units to stock automatically (FR-10). Refunds stay in the backlog as FR-25. Every screen gets a Refresh button for the iPhone home-screen app. | Owner |
| 6 Nov 2026 | Dashboard gets a daily line chart (FR-23) and a week, month or custom date filter (FR-24); FR-16 now compares any selected range | Owner |
| 6 Nov 2026 | Pushing quantities to Etsy (FR-07, FR-08) moved to the backlog until the app is proven; the app only reads from Etsy | Owner |
| 6 Nov 2026 | Cancellations and refunds (FR-10) moved to the backlog, to revisit later | Owner |
| 6 Nov 2026 | Buyer shipping is not an expense: the buyer pays it at checkout, so shipping and label costs stay out of revenue, expenses and profit. Replaces the 5 Nov postage-difference rule. | Owner |
| 5 Nov 2026 | Use Neon's free plan as the database instead of Google Sheets | Owner |
| 5 Nov 2026 | Manual stock corrections (FR-04) and the 15-second sale target (FR-06) approved | Owner |
| 5 Nov 2026 | US time decides the day and month a sale counts in | Owner |
| 5 Nov 2026 | Pull customer postage and label costs from Etsy's records; only the difference affects shop profit | Owner |
| 5 Nov 2026 | Requirements reduced: past sales entered as monthly totals (FR-18), shared costs not split across SKUs (Q4), and no confirmation step for expiry dates (FR-21) | Owner |
| 5 Nov 2026 | Long private link only, with no passcode, accepting risk R2 | Owner |
| 5 Nov 2026 | Use Vercel's free plan without asking support, accepting that it may not allow business use | Owner |
| 5 Nov 2026 | Requirements locked in this document, pending open questions | Owner |
| 5 Nov 2026 | Friend's sales entry optimized for phone; everything else for computer | Owner |
| 5 Nov 2026 | No login, with two trusted users | Owner |
| 5 Nov 2026 | Explore Vercel for hosting, aiming for no cost | Owner |
| 5 Nov 2026 | Hosted web app chosen over a Google Sheet or a local app | Owner |
| 5 Nov 2026 | App is the source of truth for stock; average cost per SKU; one exchange rate per year | Owner |
