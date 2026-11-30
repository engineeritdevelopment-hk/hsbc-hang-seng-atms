#!/usr/bin/env python3
"""Write data/atms.json from the HKMA snapshot.

Reads data/hkma-atm-snapshot.json and writes the page payload. Coordinates stay
the decimal strings from the feed. Service flags come only from the function
list and the withdrawal currencies.
"""

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT = ROOT / "data" / "hkma-atm-snapshot.json"
OUTPUT = ROOT / "data" / "atms.json"

BANKS = {
    "The Hongkong and Shanghai Banking Corporation Limited": ("HSBC", "hsbc"),
    "Hang Seng Bank Limited": ("Hang Seng", "hangseng"),
}

RULES = {
    "fx": "Yes when the function text contains 'foreign currency', or the withdrawal currencies include a code other than HKD and RMB. RMB-only withdrawal is not foreign currency. No when the fields needed to decide are present and neither applies. Unknown only if the named function is absent and the currency field is missing.",
    "rmb": "Yes when the withdrawal currencies include RMB. Deposit-only RMB does not count. Unknown if the currency field is missing.",
    "deposit": "Yes when a listed function is cash deposit. Cheque deposit alone does not count. Unknown if the function field is missing.",
    "cheque": "Yes when a listed function is cheque deposit. Unknown if the function field is missing.",
}


def blank_to_none(value):
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def functions_of(record):
    raw = blank_to_none(record.get("function"))
    if raw is None:
        return None
    parts = [part.strip() for part in raw.split(",") if part.strip()]
    return parts or None


def withdrawal_currencies(record):
    raw = blank_to_none(record.get("currencies_supported"))
    if raw is None:
        return None
    if "cash withdrawal" in raw.lower():
        if ";" in raw:
            clauses = [part.strip() for part in raw.split(";")]
        else:
            clauses = re.split(r",\s+(?=[A-Za-z][^,:]{0,40}:)", raw)
        body = ""
        for clause in clauses:
            if clause.lower().startswith("cash withdrawal") and ":" in clause:
                body = clause.split(":", 1)[1]
                break
        return [code.strip() for code in body.split(",") if code.strip()]
    return [code.strip() for code in raw.split(",") if code.strip()]


def flags(function_list, codes):
    text = None if function_list is None else " ".join(function_list).lower()
    deposit = None if text is None else "cash deposit" in text
    cheque = None if text is None else "cheque deposit" in text
    rmb = None if codes is None else "RMB" in codes
    named = text is not None and "foreign currency" in text
    other = None if codes is None else any(code not in ("HKD", "RMB") for code in codes)
    if named or other is True:
        fx = True
    elif other is False:
        fx = False
    else:
        fx = None
    return fx, rmb, deposit, cheque


def hours_of(record):
    raw = record.get("service_hours")
    if raw is None:
        return ""
    lines = []
    for line in str(raw).replace("<br>", "\n").split("\n"):
        cleaned = re.sub(r"[ \t]+", " ", line).strip()
        if cleaned:
            lines.append(cleaned)
    if lines and all(re.match(r"^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b", line) for line in lines):
        return "\n".join(lines)
    return " ".join(lines)


def address_of(record):
    return re.sub(r"\s+", " ", str(record.get("address") or "")).strip()


def district_of(record):
    return re.sub(r"\s+", " ", str(record.get("district") or "")).strip()


def pack_stats(rows):
    def bucket(subset):
        count = len(subset)
        def yes(key):
            return sum(1 for row in subset if row[key] is True)
        def no(key):
            return sum(1 for row in subset if row[key] is False)
        def unknown(key):
            return sum(1 for row in subset if row[key] is None)
        packed = {"atms": count}
        for key, label in (("fx", "fx"), ("rmb", "rmb"), ("deposit", "deposit"), ("cheque", "cheque")):
            packed[label + "Yes"] = yes(key)
            packed[label + "No"] = no(key)
            packed[label + "Unknown"] = unknown(key)
        return packed

    return {
        "all": bucket(rows),
        "HSBC": bucket([row for row in rows if row["bank"] == "HSBC"]),
        "Hang Seng": bucket([row for row in rows if row["bank"] == "Hang Seng"]),
    }


def main():
    snapshot = json.loads(SNAPSHOT.read_text())
    retrieval = snapshot["retrieval"]
    grouped = {"HSBC": [], "Hang Seng": []}
    for record in snapshot["records"]:
        bank_name = record.get("bank_name")
        if bank_name not in BANKS:
            continue
        label, _prefix = BANKS[bank_name]
        grouped[label].append(record)

    atms = []
    for label, prefix in (("HSBC", "hsbc"), ("Hang Seng", "hangseng")):
        ordered = sorted(grouped[label], key=lambda record: (district_of(record), address_of(record), str(record.get("latitude")), str(record.get("longitude"))))
        for index, record in enumerate(ordered, start=1):
            function_list = functions_of(record)
            codes = withdrawal_currencies(record)
            fx, rmb, deposit, cheque = flags(function_list, codes)
            atms.append({
                "bank": label,
                "district": district_of(record),
                "address": address_of(record),
                "hours": hours_of(record),
                "access": blank_to_none(record.get("barrier-free_access")),
                "network": blank_to_none(record.get("network")),
                "functions": function_list,
                "currencies": blank_to_none(record.get("currencies_supported")) or "",
                "withdrawalCurrencies": codes,
                "fx": fx,
                "deposit": deposit,
                "lat": str(record.get("latitude")),
                "lng": str(record.get("longitude")),
                "id": "%s-%04d" % (prefix, index),
                "rmb": rmb,
                "cheque": cheque,
            })

    payload = {
        "source": {
            "publisher": retrieval["publisher"],
            "title": retrieval["title"],
            "api": retrieval["api"] + "?lang=en",
            "dataset": retrieval["dataset"],
            "documentation": retrieval["documentation"],
            "language": "en",
            "coverage": "Hong Kong",
            "retrievedAt": retrieval["retrievedAt"],
            "retrievedAtLabel": retrieval["retrievedAtLabel"],
            "banks": {
                "HSBC": "The Hongkong and Shanghai Banking Corporation Limited",
                "Hang Seng": "Hang Seng Bank Limited",
            },
            "rules": RULES,
            "stats": pack_stats(atms),
        },
        "atms": atms,
    }
    OUTPUT.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))
    print("Wrote %s (%d ATMs)" % (OUTPUT, len(atms)))


if __name__ == "__main__":
    main()
