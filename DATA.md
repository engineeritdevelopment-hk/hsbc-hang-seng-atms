# ATM data

English ATM locations for HSBC and Hang Seng in Hong Kong, saved from the Hong Kong Monetary Authority open feed on **27 November 2026, 3:02 pm Hong Kong time**.

## Source

Hong Kong Monetary Authority, Information of Automated Teller Machines of retail banks.

- Dataset: https://data.gov.hk/en-data/dataset/hk-hkma-bankbranch-banks-atm-locator
- API: https://api.hkma.gov.hk/public/bank-svf-info/banks-atm-locator?lang=en
- Field guide: https://apidocs.hkma.gov.hk/documentation/bank-svf-info/banks-atm-locator/

The API’s HTTP `Date` headers on the three calls were `Fri, 27 Nov 2026 07:02:12 GMT`, `07:02:17 GMT`, and `07:02:23 GMT`.

## How this copy was made

The feed returns at most 1000 rows. These requests were made from this environment:

1. `https://api.hkma.gov.hk/public/bank-svf-info/banks-atm-locator?lang=en&pagesize=1000&offset=0` — 1000 records
2. The same URL with `offset=1000` — 1000 records
3. The same URL with `offset=2000` — 3 records

That is 2003 ATMs for all retail banks in the feed. This app keeps two of them:

| Name in the feed | Name on the map | Machines |
| --- | --- | --- |
| The Hongkong and Shanghai Banking Corporation Limited | HSBC | 392 |
| Hang Seng Bank Limited | Hang Seng | 286 |

`data/hkma-atm-snapshot.json` holds those 678 records as returned. `scripts/normalize_atms.py` writes `data/atms.json` for the page. Latitude and longitude are the original decimal strings. Nothing was geocoded or typed in by hand.

## Service flags

Every kept record has both a function list and a currency list, so none are unknown. The page still treats a missing flag as unknown and hides that machine when that filter is on.

Cash deposit is **yes** only when a listed function is cash deposit. Cheque deposit is **yes** only when a listed function is cheque deposit. RMB withdrawal is **yes** when RMB is a withdrawal currency. A currency listed only under cash deposit does not count. Foreign-currency withdrawal is **yes** when the function text contains “foreign currency”, or when the withdrawal currencies include a code other than HKD and RMB. RMB-only withdrawal is not foreign currency. A missing flag stays unknown, and that machine is hidden while its filter is on.

| | HSBC | Hang Seng | Total |
| --- | ---: | ---: | ---: |
| ATMs | 392 | 286 | 678 |
| Cash deposit: yes | 82 | 215 | 297 |
| Cash deposit: no | 310 | 71 | 381 |
| Cash deposit: unknown | 0 | 0 | 0 |
| RMB withdrawal: yes | 129 | 118 | 247 |
| RMB withdrawal: no | 263 | 168 | 431 |
| RMB withdrawal: unknown | 0 | 0 | 0 |
| Foreign-currency withdrawal: yes | 47 | 72 | 119 |
| Foreign-currency withdrawal: no | 345 | 214 | 559 |
| Foreign-currency withdrawal: unknown | 0 | 0 | 0 |
| Cheque deposit: yes | 1 | 143 | 144 |
| Cheque deposit: no | 391 | 143 | 534 |
| Cheque deposit: unknown | 0 | 0 | 0 |

All 119 foreign-currency machines name that function and also list a withdrawal currency other than HKD and RMB. Another 144 machines list RMB as the only non-HKD withdrawal currency. Those stay available under RMB withdrawal and are excluded from foreign currency. The detail card lists the currencies from the feed.

## Limits

- This is a snapshot. Opening the page does not call HKMA again. The Authority updates the feed as needed.
- Hong Kong only. Machines outside Hong Kong are not in the feed.
- Each row is one machine. 28 coordinate pairs are shared by more than one machine (63 machines). The map nudges those markers a few metres apart so each can be clicked. Distance still uses the HKMA coordinate.
- District names are unchanged, so both “Sha Tin District” and “Shatin” appear.
- One Hang Seng machine, B2/F, 83 Des Voeux Road Central, has no network in the feed.
- Some hours follow a mall or an MTR station instead of a clock time.
- Distances in the app are straight-line, not walking routes.
