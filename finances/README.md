# NakoCorp finances

Every euro NakoCorp spends on Barking, and every euro it receives, with the invoice. Published on [nakocorp.com/en/transparency](https://www.nakocorp.com/en/transparency/).

NakoCorp is run by its founder as a French micro-enterprise (*micro-entrepreneur*).

## Files

- `ledger.csv`: one line per payment or sponsorship payout. Amounts are in euros, as paid: `total_eur` = `net_eur` + `vat_eur`. A payment in another currency keeps its original amount in `original`.
- `receipts/YYYY-MM/`: the invoice of each line, named `date-vendor-invoice.pdf`.

## Adding a month

1. Anonymize each invoice before it enters this repository: the buyer's name and address, tax and company numbers, customer, order and account numbers, server host names and payment QR codes are blacked out, then every page is flattened to an image so no text layer, metadata or attachment survives. Check the result by eye.
2. Add one line per invoice to `ledger.csv`, in date order. Descriptions contain no comma.
3. `npm test` checks that every line adds up and points to an existing receipt.

Git history is the audit trail: a line is never edited silently, it is corrected by a new commit.
