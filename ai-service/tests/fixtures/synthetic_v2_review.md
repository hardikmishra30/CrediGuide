# Synthetic v2: expected model review

The oracle in `synthetic_v2_expected.py` transcribes the visual detail tables, not the parser output.
Page 1 supplies report date and data cutoff only. Page 2's 598 is explicitly a placeholder, not a measured score.
Pages 3–7 contain the nine accounts; page 8's differently ordered index is not a second set of accounts.
Each monthly date represents a month, not a transaction date. Only the 36 in-window cells are records.

- Details and index agree: five cards, four loans; six active, two closed, one settled.
- Reported active balances: 233,150 + 277,494 = 510,644. Known overdue: 3,200 + 19,586 = 22,786;
  ACC-05's missing overdue is excluded, not zero. Active loan EMI: 13,538 + 9,793 = 23,331.
- Nine late buckets across five accounts (03, 04, 06, 07, 09); worst bucket 180 is **151 or more**,
  not an exact day count. ACC-03 and ACC-07 have exact snapshot DPD 24 and 56, consistent with
  their November ranges. ACC-04 and ACC-06 have historical delays but explicitly zero current overdue.
- ACC-05 last reported April 2026; later XXX cells are non-reporting, not payments or delinquency.
  Post-closure CLS and SET cells describe lifecycle, not later payments. ACC-09 has sub-standard classification
  despite zero current DPD: keep historical default/settlement distinct from the zero current balance.
  63,615 principal at default = 45,000 paid + 18,615 written off.
- ENQ-01 (4 Dec) is **after** the printed 30 Nov data cutoff, but before the 20 Dec report date.
  Preserve the detail date; do not drop or move this row. Relative to report date, the 30/90/180/365-day
  detail counts are 3/4/5/7, matching page 2. Purpose counts 6/3/1/1/1 and total 12 agree.
- The index heading says “Active and Closed” but explicitly includes the settled account. Do not
  reclassify it. No arithmetic discrepancy found in the three requested totals.
