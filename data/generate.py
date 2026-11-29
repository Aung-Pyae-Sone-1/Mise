"""Synthetic data for the Mise demo restaurant: an Italian bistro in Bangkok, all amounts in Thai baht."""

import argparse
import csv
import json
import math
import random
from datetime import date, timedelta
from pathlib import Path

import bcrypt
import holidays

SEED = 2026
DAYS = 56


def _end_date():
    """Last day of data. Default: yesterday, so the demo never looks stale. Override: --end 2026-11-28"""
    parser = argparse.ArgumentParser(description="Generate the Mise demo data.")
    parser.add_argument("--end", type=date.fromisoformat, default=date.today() - timedelta(days=1),
                        help="last day of data (default: yesterday)")
    return parser.parse_args().end


END = _end_date()
START = END - timedelta(days=DAYS - 1)
THAI = holidays.Thailand(years=range(START.year, END.year + 2))

# name: (unit, cost per unit in baht, shelf life in days; None = no expiry tracked)
INGREDIENTS = {
    "ribeye beef":   ("g",   1.10,   5),
    "minced beef":   ("g",   0.35,   3),
    "spaghetti":     ("g",   0.06,   None),
    "tomato sauce":  ("g",   0.08,   10),
    "pancetta":      ("g",   0.55,   7),
    "eggs":          ("pcs", 4.00,   21),
    "parmesan":      ("g",   0.85,   60),
    "mascarpone":    ("g",   0.35,   10),
    "butter":        ("g",   0.38,   30),
    "olive oil":     ("ml",  0.30,   None),
    "garlic":        ("g",   0.10,   30),
    "red wine":      ("ml",  0.30,   None),
    "beer":          ("pcs", 75.00,  None),
    "coffee beans":  ("g",   0.80,   None),
    "bottled water": ("pcs", 6.00,   None),
}

# name: (price in baht, {ingredient: quantity per serving})
MENU = {
    "Ribeye Steak 200 g":  (790, {"ribeye beef": 200, "butter": 15, "garlic": 4, "olive oil": 8}),
    "Ribeye Steak 300 g":  (1090, {"ribeye beef": 300, "butter": 20, "garlic": 6, "olive oil": 12}),
    "Spaghetti Bolognese": (380, {"spaghetti": 100, "minced beef": 120, "tomato sauce": 150,
                                    "parmesan": 10, "olive oil": 10, "garlic": 5, "red wine": 50}),
    "Spaghetti Carbonara": (420, {"spaghetti": 100, "pancetta": 60, "eggs": 2, "parmesan": 25}),
    "Tiramisu":            (220,  {"mascarpone": 100, "eggs": 1, "coffee beans": 12}),
    "House Red, glass":    (280,  {"red wine": 150}),
    "House Red, bottle":   (1200, {"red wine": 750}),
    "Beer":                (180,  {"beer": 1}),
    "Espresso":            (90,   {"coffee beans": 9}),
    "Americano":           (100,  {"coffee beans": 18}),
    "Water":               (80,   {"bottled water": 1}),
}

# every ingredient used in a recipe must be defined above
for item, (price, recipe) in MENU.items():
    for name in recipe:
        assert name in INGREDIENTS, f"{item} uses unknown ingredient: {name}"

# average number sold per day on a normal day
BASE_DEMAND = {
    "Ribeye Steak 200 g": 12,
    "Ribeye Steak 300 g": 8,
    "Spaghetti Bolognese": 15,
    "Spaghetti Carbonara": 14,
    "Tiramisu": 10,
    "House Red, glass": 22,
    "House Red, bottle": 5,
    "Beer": 18,
    "Espresso": 25,
    "Americano": 12,
    "Water": 20,
}
assert BASE_DEMAND.keys() == MENU.keys()

WEEKDAY_FACTOR = [0.70, 0.75, 0.85, 0.95, 1.30, 1.50, 1.20]  # Monday ... Sunday
HOLIDAY_FACTOR = 1.30


def cost_per_serving(recipe):
    return sum(INGREDIENTS[name][1] * qty for name, qty in recipe.items())


def daily_sales(extra=0):
    """Return {date: {menu item: quantity sold}} for every day in the window (+ extra days after END)."""
    rng = random.Random(SEED)
    sales = {}
    for i in range(DAYS + extra):
        day = START + timedelta(days=i)
        factor = WEEKDAY_FACTOR[day.weekday()]
        if day in THAI:
            factor *= HOLIDAY_FACTOR
        sales[day] = {}
        for item, base in BASE_DEMAND.items():
            mean = base * factor
            sales[day][item] = max(0, round(rng.gauss(mean, mean ** 0.5)))
    return sales


# ---------- stock: deliveries, daily use, stock counts ----------

SAFETY = 1.25       # each order covers this much more than the expected use until the next delivery
DISCARD_AFTER = 3   # staff throw away expired stock this many days after it expired
PACK = {"g": 500, "ml": 500, "pcs": 6}  # orders are rounded up to whole packs
PACK_OVERRIDE = {"red wine": 4500, "beer": 24, "bottled water": 24, "eggs": 30,
                 "coffee beans": 1000, "olive oil": 1000, "spaghetti": 1000, "tomato sauce": 1000}

# deliveries bigger than needed, planted to create alerts on the dashboard
EXTRA_DELIVERIES = [
    ("mascarpone", END - timedelta(days=8), 20000),   # expires 2 days after END: red
    ("pancetta", END - timedelta(days=3), 10000),     # expires 4 days after END: orange
    ("minced beef", END - timedelta(days=6), 12000),  # expired 3 days before END, still on the shelf
]
# stock lost outside of sales (spilled, fridge failure)
LOSSES = [
    (END - timedelta(days=14), "mascarpone", 2500),
    (END - timedelta(days=1), "parmesan", 1400),   # pushes parmesan below its minimum level
]
# dishes that really use more than their recipe says: {menu item: {ingredient: multiplier}}
PORTION_DRIFT = {
    "Ribeye Steak 300 g": {"ribeye beef": 1.12},
    "Spaghetti Bolognese": {"minced beef": 1.15},
    "Spaghetti Carbonara": {"pancetta": 1.20},
}


def avg_daily_use(ing):
    """Units used on a normal day, according to the recipes."""
    return sum(BASE_DEMAND[item] * recipe.get(ing, 0) for item, (_, recipe) in MENU.items())


def expected_use(ing, day, thai):
    factor = WEEKDAY_FACTOR[day.weekday()]
    if day in thai:
        factor *= HOLIDAY_FACTOR
    return avg_daily_use(ing) * factor


def is_fresh(ing):
    shelf = INGREDIENTS[ing][2]
    return shelf is not None and shelf <= 10


def delivery_weekdays(ing):
    return [0, 3] if is_fresh(ing) else [0]  # Monday and Thursday, or Monday only


def next_delivery(ing, day):
    for k in range(1, 8):
        if (day + timedelta(days=k)).weekday() in delivery_weekdays(ing):
            return day + timedelta(days=k)


def pack_size(ing):
    return PACK_OVERRIDE.get(ing, PACK[INGREDIENTS[ing][0]])


def stock_levels(ing):
    """Minimum and maximum stock level: about 1.5 and 10 days of normal use."""
    step = 6 if INGREDIENTS[ing][0] == "pcs" else 100
    use = avg_daily_use(ing)
    return max(step, round(1.5 * use / step) * step), max(step, round(10 * use / step) * step)


def simulate_stock(sales):
    """Run the restaurant day by day. Returns (batches, stock counts, totals, emergency top-ups, adjustments)."""
    rng = random.Random(SEED + 1)  # separate from the sales generator, so sales never change
    thai = THAI
    batches = {ing: [] for ing in INGREDIENTS}
    counts = []
    totals = {ing: {"expected": 0.0, "used": 0.0, "lost": 0.0, "discarded": 0.0} for ing in INGREDIENTS}
    adjustments = []  # stock that left the shelf without being cooked
    emergencies = 0

    def add_batch(ing, day, qty, kind, price_factor=None):
        unit, cost, shelf = INGREDIENTS[ing]
        factor = price_factor or rng.uniform(0.95, 1.08)  # supplier prices move a little
        batches[ing].append({
            "ingredient": ing, "qty_received": qty, "qty_remaining": qty,
            "unit_cost": round(cost * factor, 4), "received_at": day,
            "expires_at": day + timedelta(days=shelf) if shelf else None, "kind": kind,
        })

    def usable(ing, day):
        return [b for b in batches[ing]
                if b["qty_remaining"] > 0 and (b["expires_at"] is None or b["expires_at"] >= day)]

    def take(ing, day, qty):
        """Use stock, first-expired-first-out. Returns what could not be covered."""
        for b in sorted(usable(ing, day), key=lambda b: b["expires_at"] or date.max):
            used = min(b["qty_remaining"], qty)
            b["qty_remaining"] = round(b["qty_remaining"] - used, 3)
            qty -= used
            if qty <= 0.001:
                return 0
        return qty

    days = [START - timedelta(days=1)] + [START + timedelta(days=i) for i in range(DAYS)]
    for day in days:
        opening = day < START  # the day before the data starts: only the opening delivery
        for ing in INGREDIENTS:
            unit = INGREDIENTS[ing][0]

            # 1. staff throw away stock that expired a few days ago
            for b in batches[ing]:
                if b["expires_at"] and b["qty_remaining"] > 0 and day > b["expires_at"] + timedelta(days=DISCARD_AFTER):
                    totals[ing]["discarded"] += b["qty_remaining"]
                    if b["qty_remaining"] >= 0.001:
                        adjustments.append({"ingredient": ing, "day": day, "reason": "discard",
                                            "qty_change": -round(b["qty_remaining"], 3),
                                            "note": "expired stock thrown away"})
                    b["qty_remaining"] = 0.0

            # 2. deliveries: order up to what the next days need, plus the planted extras
            if opening or day.weekday() in delivery_weekdays(ing):
                stock = sum(b["qty_remaining"] for b in usable(ing, day))
                if opening:
                    need = 3 * expected_use(ing, START, thai)
                else:
                    nxt = next_delivery(ing, day)
                    need = sum(expected_use(ing, day + timedelta(days=k), thai) for k in range((nxt - day).days))
                pack = pack_size(ing)
                qty = math.ceil(max(0, SAFETY * need - stock) / pack) * pack
                if qty > 0:
                    add_batch(ing, day, qty, "regular")
            for extra_ing, extra_day, qty in EXTRA_DELIVERIES:
                if extra_ing == ing and extra_day == day:
                    add_batch(ing, day, qty, "extra")

            if opening:
                continue

            # 3. the day's use: sales x recipe, with portion drift and a little noise, plus losses
            day_sales = sales[day]
            expected = sum(day_sales[item] * recipe.get(ing, 0) for item, (_, recipe) in MENU.items())
            actual = sum(day_sales[item] * recipe.get(ing, 0) * PORTION_DRIFT.get(item, {}).get(ing, 1.0)
                         for item, (_, recipe) in MENU.items())
            actual *= rng.gauss(1.0, 0.02)
            if unit == "pcs":
                actual = round(actual)
            lost = sum(q for d, i, q in LOSSES if d == day and i == ing)
            if lost:
                adjustments.append({"ingredient": ing, "day": day, "reason": "loss",
                                    "qty_change": -lost, "note": "spilled or fridge failure"})
            short = take(ing, day, actual + lost)
            if short > 0:  # ran out: someone buys more at a nearby market
                emergencies += 1
                add_batch(ing, day, math.ceil(short), "emergency", price_factor=1.3)
                take(ing, day, short)
            totals[ing]["expected"] += expected
            totals[ing]["used"] += actual
            totals[ing]["lost"] += lost

            # 4. end-of-day stock count: everything on the shelf, even expired stock
            total = sum(b["qty_remaining"] for b in batches[ing])
            counted = int(total) if unit == "pcs" else round(total / 10) * 10
            counts.append({"ingredient": ing, "counted_at": day, "counted_qty": counted})

    return [b for ing in INGREDIENTS for b in batches[ing]], counts, totals, emergencies, adjustments


# ---------- output files ----------

ROOT = Path(__file__).resolve().parent.parent
BUSINESS = "Mise Trattoria"
DEMO_USERS = [  # username, name, password, role
    ("demo_owner", "Demo Owner", "owner123", "owner"),
    ("demo_staff", "Demo Staff", "staff123", "staff"),
]
DEMO_SALT = b"$2b$12$" + b"mise" * 5 + b"mO"  # fixed salt only so the seed file does not change on every run
SAMPLE_RENAMES = {"Spaghetti Carbonara": "Carbonara"}  # an item name the app must ask the owner to match


def sql_str(value):
    return "'" + str(value).replace("'", "''") + "'"


def values(rows):
    return ",\n  ".join("(" + ", ".join(r) + ")" for r in rows)


def write_seed(path, sales, batches, counts, adjustments):
    biz = sql_str(BUSINESS)
    owner, staff = sql_str("demo_owner"), sql_str("demo_staff")
    users = [(sql_str(u), sql_str(n), sql_str(f"{u}@mise.test"),
              sql_str(bcrypt.hashpw(pw.encode(), DEMO_SALT).decode()), sql_str(role))
             for u, n, pw, role in DEMO_USERS]
    ingredients = []
    for name, (unit, cost, _) in INGREDIENTS.items():
        low, high = stock_levels(name)
        ingredients.append((sql_str(name), sql_str(unit), f"{cost:.4f}", f"{low:.3f}", f"{high:.3f}"))
    menu = [(sql_str(name), f"{price:.2f}") for name, (price, _) in MENU.items()]
    recipes = [(sql_str(item), sql_str(ing), f"{qty:.3f}")
               for item, (_, recipe) in MENU.items() for ing, qty in recipe.items()]
    batch_rows = [(sql_str(b["ingredient"]), f"{b['qty_received']:.3f}", f"{b['qty_remaining']:.3f}",
                   f"{b['unit_cost']:.4f}", sql_str(b["received_at"]),
                   sql_str(b["expires_at"]) if b["expires_at"] else "NULL")
                  for b in sorted(batches, key=lambda b: (b["received_at"], b["ingredient"]))]
    count_rows = [(sql_str(c["ingredient"]), sql_str(f"{c['counted_at']} 22:00:00+07"), f"{c['counted_qty']:.3f}")
                  for c in counts]
    adjustment_rows = [(sql_str(a["ingredient"]), f"{a['qty_change']:.3f}", sql_str(a["reason"]),
                        sql_str(a["day"]), sql_str(a["note"]))
                       for a in sorted(adjustments, key=lambda a: (a["day"], a["ingredient"]))]
    upload_rows, sale_rows = [], []
    for day, items in sales.items():
        filename = f"sales_{day}.csv"
        upload_rows.append((sql_str(filename), sql_str(day), sql_str(f"{day} 23:00:00+07")))
        sale_rows += [(sql_str(filename), sql_str(item), str(qty)) for item, qty in items.items() if qty > 0]

    sql = f"""-- Demo data for Mise. SYNTHETIC: made by data/generate.py (seed {SEED}), not real sales.
-- Window: {START} to {END}. Currency: Thai baht.
-- Run once on a freshly migrated, empty database:  psql "$DATABASE_URL" -f db/seeds/001_demo.sql
-- To start over:  TRUNCATE businesses RESTART IDENTITY CASCADE;
-- Ids are identity columns, so every row is linked by name instead of by id.

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM businesses WHERE name = {biz}) THEN
    RAISE EXCEPTION 'The demo business already exists. To reload: TRUNCATE businesses RESTART IDENTITY CASCADE;';
  END IF;
END $$;

INSERT INTO businesses (name) VALUES ({biz});

INSERT INTO users (business_id, name, username, email, password_hash, role)
SELECT b.id, v.name, v.username, v.email, v.hash, v.role
FROM businesses b CROSS JOIN
(VALUES
  {values([(u, n, e, h, r) for u, n, e, h, r in users])}
) AS v(username, name, email, hash, role)
WHERE b.name = {biz};

INSERT INTO ingredients (business_id, name, unit, cost_per_unit, min_level, max_level)
SELECT b.id, v.name, v.unit, v.cost, v.min_level, v.max_level
FROM businesses b CROSS JOIN
(VALUES
  {values(ingredients)}
) AS v(name, unit, cost, min_level, max_level)
WHERE b.name = {biz};

INSERT INTO menu_items (business_id, name, price)
SELECT b.id, v.name, v.price
FROM businesses b CROSS JOIN
(VALUES
  {values(menu)}
) AS v(name, price)
WHERE b.name = {biz};

INSERT INTO recipes (menu_item_id, ingredient_id, business_id, manual_qty)
SELECT m.id, i.id, b.id, v.qty
FROM businesses b CROSS JOIN
(VALUES
  {values(recipes)}
) AS v(item, ingredient, qty)
JOIN menu_items m ON m.business_id = b.id AND m.name = v.item
JOIN ingredients i ON i.business_id = b.id AND i.name = v.ingredient
WHERE b.name = {biz};

INSERT INTO ingredient_batches (ingredient_id, qty_received, qty_remaining, unit_cost, received_at, expires_at)
SELECT i.id, v.qty_received, v.qty_remaining, v.unit_cost, v.received_at::date, v.expires_at::date
FROM businesses b CROSS JOIN
(VALUES
  {values(batch_rows)}
) AS v(ingredient, qty_received, qty_remaining, unit_cost, received_at, expires_at)
JOIN ingredients i ON i.business_id = b.id AND i.name = v.ingredient
WHERE b.name = {biz};

INSERT INTO stock_counts (ingredient_id, counted_qty, counted_at, counted_by)
SELECT i.id, v.qty, v.counted_at::timestamptz, (SELECT id FROM users WHERE username = {staff})
FROM businesses b CROSS JOIN
(VALUES
  {values(count_rows)}
) AS v(ingredient, counted_at, qty)
JOIN ingredients i ON i.business_id = b.id AND i.name = v.ingredient
WHERE b.name = {biz};

INSERT INTO stock_adjustments (ingredient_id, qty_change, reason, adjusted_on, note, created_by)
SELECT i.id, v.qty_change, v.reason, v.adjusted_on::date, v.note, (SELECT id FROM users WHERE username = {staff})
FROM businesses b CROSS JOIN
(VALUES
  {values(adjustment_rows)}
) AS v(ingredient, qty_change, reason, adjusted_on, note)
JOIN ingredients i ON i.business_id = b.id AND i.name = v.ingredient
WHERE b.name = {biz};

INSERT INTO uploads (business_id, uploaded_by, filename, period_start, period_end, status, created_at)
SELECT b.id, (SELECT id FROM users WHERE username = {owner}), v.filename, v.day::date, v.day::date,
       'imported', v.created_at::timestamptz
FROM businesses b CROSS JOIN
(VALUES
  {values(upload_rows)}
) AS v(filename, day, created_at)
WHERE b.name = {biz};

INSERT INTO sales (business_id, menu_item_id, upload_id, sold_on, quantity, unit_price)
SELECT b.id, m.id, u.id, u.period_start, v.qty, m.price
FROM businesses b CROSS JOIN
(VALUES
  {values(sale_rows)}
) AS v(filename, item, qty)
JOIN uploads u ON u.business_id = b.id AND u.filename = v.filename
JOIN menu_items m ON m.business_id = b.id AND m.name = v.item
WHERE b.name = {biz};

COMMIT;
"""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(sql, encoding="utf-8")
    return len(sale_rows)


def write_sample_csv(path, day, items):
    """One day of sales in the upload format. One item name is written differently on purpose."""
    with open(path, "w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)  # quotes names that contain a comma, like "House Red, glass"
        writer.writerow(["date", "item_name", "quantity"])
        for item, qty in items.items():
            if qty > 0:
                writer.writerow([day, SAMPLE_RENAMES.get(item, item), qty])


def write_answer_key(path, totals, next_day):
    """The truth, for Phase 2: what the dishes really use and how much was wasted. The app never reads this."""
    key = {
        "note": "Synthetic data. Answer key for testing recipe learning. The app must never read this file.",
        "window": {"start": str(START), "end": str(END)},
        "sample_csv_day": str(next_day),
        "recipes": {
            item: {
                "manual": recipe,
                "true": {ing: round(qty * PORTION_DRIFT.get(item, {}).get(ing, 1.0), 3) for ing, qty in recipe.items()},
            }
            for item, (_, recipe) in MENU.items()
        },
        "portion_drift": PORTION_DRIFT,
        "daily_noise": "actual use = true recipe x sales x gauss(1, 0.02)",
        "planted": {
            "extra_deliveries": [{"ingredient": i, "date": str(d), "qty": q} for i, d, q in EXTRA_DELIVERIES],
            "losses": [{"date": str(d), "ingredient": i, "qty": q} for d, i, q in LOSSES],
        },
        "usage_totals": {
            ing: {k: round(v, 1) for k, v in t.items()} | {"unit": INGREDIENTS[ing][0]}
            for ing, t in totals.items()
        },
    }
    path.write_text(json.dumps(key, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")



if __name__ == "__main__":
    for item, (price, recipe) in MENU.items():
        cost = cost_per_serving(recipe)
        margin = (price - cost) / price * 100
        print(f"{item:<22} price {price:>6,.0f}  cost {cost:>6.1f}  margin {margin:>4.0f}%")

    all_sales = daily_sales(extra=1)
    next_day = END + timedelta(days=1)
    sales = {d: v for d, v in all_sales.items() if d <= END}
    print(f"\n{START} to {END}: {len(sales)} days")
    print("Thai holidays in window:", [str(d) for d in sales if d in THAI])
    for item in MENU:
        total = sum(day[item] for day in sales.values())
        print(f"{item:<22} {total:>5} sold")
    print()
    for day, items in list(sales.items())[:7]:
        print(day, day.strftime("%a"), sum(items.values()), "items")

    batches, counts, totals, emergencies, adjustments = simulate_stock(sales)
    print(f"\n{len(batches)} batches ({emergencies} emergency top-ups), {len(counts)} stock counts, {len(adjustments)} stock adjustments")
    print(f"\nStock at the end of {END}:")
    for ing, (unit, cost, shelf) in INGREDIENTS.items():
        mine = [b for b in batches if b["ingredient"] == ing and b["qty_remaining"] > 0]
        stock = sum(b["qty_remaining"] for b in mine)
        low, high = stock_levels(ing)
        flags = []
        dated = [b for b in mine if b["expires_at"] and b["qty_remaining"] >= 0.5 * avg_daily_use(ing)]
        if dated:
            days_left = (min(b["expires_at"] for b in dated) - END).days
            if days_left < 0:
                flags.append(f"EXPIRED {-days_left}d ago")
            elif days_left <= 2:
                flags.append(f"RED: expires in {days_left}d")
            elif days_left <= 5:
                flags.append(f"ORANGE: expires in {days_left}d")
        if stock < low:
            flags.append("LOW STOCK")
        print(f"{ing:<14} {stock:>9,.0f} {unit:<3} (min {low:>6,})  {' '.join(flags)}")
    print("\nUse vs recipe x sales:")
    for ing in INGREDIENTS:
        t = totals[ing]
        extra = t["used"] + t["lost"] + t["discarded"] - t["expected"]
        print(f"{ing:<14} expected {t['expected']:>9,.0f}  extra {extra:>8,.0f} ({extra / t['expected'] * 100:>5.1f}%)")

    n_sales = write_seed(ROOT / "db" / "seeds" / "001_demo.sql", sales, batches, counts, adjustments)
    write_sample_csv(ROOT / "data" / "sample_sales.csv", next_day, all_sales[next_day])
    write_answer_key(ROOT / "data" / "answer_key.json", totals, next_day)
    print(f"\nWrote db/seeds/001_demo.sql ({n_sales} sales rows), data/sample_sales.csv ({next_day}), data/answer_key.json")
