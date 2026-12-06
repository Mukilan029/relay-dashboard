![Relay — Service monitoring](./cover.svg)

**[Run locally](#run-locally) · [Metric definitions](#how-to-read-the-numbers) · [Data](data/service-usage.json) · [Tests](usage.test.js)**

---

Explore 30 days of requests, errors, latency and cost across eight services. Filter the chart by service, inspect missing records and export the current selection as CSV.

| October · Search | Oct 17–23 | Oct 24–30 |
| :--- | ---: | ---: |
| Failed requests | 13,495 | 42,156 |
| Error rate | 0.84% | 2.70% |
| Highest daily p95 | 598 ms | 1,389 ms |

## Run locally

Use Node.js 20 or newer. No package installation is required.

```sh
node --test
node server.js
```

Open [localhost:3000](http://127.0.0.1:3000). Press **1**, **2** or **3** to switch metrics, then use the arrow keys to explore daily values.

## Investigate the change

Open **search**. It handled slightly less traffic in October 24–30 than in October 17–23, yet failures went from 13,495 to 42,156. The error rate rose from 0.84% to 2.70%. The highest daily p95 more than doubled, from 598 ms to 1,389 ms. I’d check what changed around October 21, when both measures started climbing.

Click **Show only search** to see that service on the chart. Its 2.70% error rate covers October 24–30. The table starts with the full October 1–30 range, when 1.14% of search requests failed. The service and date controls also determine which records go into the CSV. The search field above the table only narrows the rows.

Press `/` to find a service or jump to a section. Use `1`, `2` and `3` to switch between requests, error rate and latency. Focus the chart and use the left and right arrows to read daily values. Shaded strips mark weekends.

## How to read the numbers

- Error rate is total failures divided by total requests. A quiet Sunday gets less weight than a busy Monday.
- Peak p95 is the highest reported daily service p95 in view. The raw request durations needed to calculate a combined percentile aren’t available.
- Extra failures compare the last seven days with the previous seven. For search, 1,564,182 recent requests at the earlier failure rate would give about 13,147 failures. The difference from 42,156 is about 29,009. This is an estimate, not a diagnosis.
- For shorter ranges the comparison uses two equal windows and drops the earliest day if needed. Missing days or a window without traffic disable the estimate for that service. The attention panel shows up to two services with a rise of at least 0.25 percentage points and at least one estimated extra failure, ranked by impact. The cutoff is a triage choice.

## What changed in the data

The original 241 rows are in `data/service-usage.json`. The API keeps 239 of 240 expected service records. All 30 dates have reports, including October 19 with only seven services. The daily average includes that partial date. The API assumes one daily record per service because each service in this file runs in one region.

- October 12 has an exact repeat for payments-api. It counts once.
- On October 19, Payments-API conflicts with an earlier payments-api entry after case normalization. I kept the first valid row and set the second aside. Its 588,035 requests look more like web-gateway traffic, and that service is missing that day. There’s no reliable way to confirm the label, so the gap stays visible. The totals exclude that row.
- The October 9 search cost is negative. It might be a credit. I left it out of spend until that’s confirmed and marked the total incomplete.
- Media-resize on October 5 and auth-api on October 15 have no p95. Their traffic, errors and costs still count.

## Code and checks

`GET /api/usage` returns normalized rows and an audit summary. The server reads the file on startup. The browser filters those rows locally, which keeps the API small for a month of data. The optional file picker under **Data quality** runs the same checks in memory. Reloading restores the server file.

`public/usage.js` contains the calculations. `usage.test.js` covers duplicate and conflicting records, invalid counters, missing measurements, gaps, comparisons and the October totals. The logo and metric icons are drawn for Relay. The remaining interface icons use the Lucide license in `ICONS-LICENSE.txt`.

## What I’d change next

I’d add a way to resolve conflicting records against a stable source ID. That would let an operator correct October 19 and see how the totals change without editing the input file.
