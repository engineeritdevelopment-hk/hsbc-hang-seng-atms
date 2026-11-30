# HSBC and Hang Seng ATMs

A static map of HSBC and Hang Seng Bank ATMs in Hong Kong. Filters cover cash deposit, RMB withdrawal, foreign-currency withdrawal, and cheque deposit. The locations come from the Hong Kong Monetary Authority feed.

Live site: https://hsbc-hang-seng-atms.vercel.app

## Run locally

From this folder:

```bash
python3 -m http.server 8765
```

Then open http://127.0.0.1:8765

`scripts/normalize_atms.py` rebuilds `data/atms.json` from `data/hkma-atm-snapshot.json`. The page does not call HKMA when it opens. See `DATA.md` for the snapshot date and the flag rules.
