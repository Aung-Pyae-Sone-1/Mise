import numpy as np
import pandas as pd
import pytest

# true recipes: ingredient id -> {menu item id: quantity per serving}
TRUE_RECIPES = {1: {1: 200.0, 2: 300.0}, 2: {2: 15.0, 3: 50.0}}
WEEKDAY_FACTOR = [0.70, 0.75, 0.85, 0.95, 1.30, 1.50, 1.20]   # Monday ... Sunday


@pytest.fixture
def make_learning_data():
    """Factory: usage and sales tables where usage = sales x true recipe (x optional noise)."""
    def make(days=60, noise=0.0, seed=1):
        rng = np.random.default_rng(seed)
        dates = pd.date_range("2026-10-01", periods=days)
        sales = []
        for d in dates:
            f = WEEKDAY_FACTOR[d.day_of_week]
            for item, base in {1: 12, 2: 8, 3: 15}.items():
                sales.append({"menu_item_id": item, "day": d, "qty": float(rng.poisson(base * f))})
        sales = pd.DataFrame(sales)

        usage = []
        for ing, recipe in TRUE_RECIPES.items():
            for d in dates:
                day_sales = sales[sales["day"] == d].set_index("menu_item_id")["qty"]
                use = sum(day_sales[item] * qty for item, qty in recipe.items())
                usage.append({"ingredient_id": ing, "day": d,
                              "actual_use": float(use * rng.normal(1.0, noise)) if noise else float(use)})
        return pd.DataFrame(usage), sales
    return make


@pytest.fixture
def make_history():
    """Factory: sales history with a clean weekday pattern, holidays 1.5x busier."""
    def make(start="2026-10-01", days=35):
        rows = []
        for d in pd.date_range(start, periods=days):
            mult = 1.5 if d.date().isoformat() in ("2026-10-13", "2026-10-23") else 1.0
            f = WEEKDAY_FACTOR[d.day_of_week] * mult
            rows.append({"menu_item_id": 1, "day": d, "qty": 10 * f})
            rows.append({"menu_item_id": 2, "day": d, "qty": 20 * f})
        return pd.DataFrame(rows)
    return make