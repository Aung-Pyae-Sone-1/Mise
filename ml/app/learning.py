import numpy as np
import pandas as pd
from scipy.optimize import nnls

from .errors import DataError

MIN_DAYS = 28   # four full weeks: every weekday is seen four times


def learn_recipes(usage: pd.DataFrame, sales: pd.DataFrame) -> dict:
    """Learn grams (or ml, pcs) per serving with non-negative least squares.

    usage: columns ingredient_id, day, actual_use   (one row per ingredient per day)
    sales: columns menu_item_id, day, qty
    """
    if usage.duplicated(["ingredient_id", "day"]).any():
        raise DataError("usage has two rows for the same ingredient and day")

    usage = usage.assign(day=pd.to_datetime(usage["day"]))
    sales = sales.assign(day=pd.to_datetime(sales["day"]))

    # sales matrix: one row per day, one column per menu item (repeated rows are summed)
    X = sales.pivot_table(index="day", columns="menu_item_id", values="qty",
                          aggfunc="sum", fill_value=0).astype(float)

    missing = sorted(set(usage["day"]) - set(X.index))
    if missing:
        raise DataError(f"{len(missing)} usage day(s) have no sales rows, first: {missing[0].date()}")

    recipes, fits = [], []
    for ing_id, g in usage.groupby("ingredient_id"):
        if len(g) < MIN_DAYS:
            raise DataError(f"ingredient {ing_id} has {len(g)} days of usage, need at least {MIN_DAYS}")

        g = g.sort_values("day")
        A = X.loc[g["day"]].to_numpy()
        y = g["actual_use"].to_numpy(float)
        try:
            coef, rnorm = nnls(A, y)
        except RuntimeError as exc:                       # scipy gave up
            raise DataError(f"the fit did not converge for ingredient {ing_id}") from exc

        fits.append({"ingredient_id": int(ing_id), "days_used": len(g),
                     "rmse": round(float(rnorm / np.sqrt(len(g))), 3)})
        for item_id, qty in zip(X.columns, coef):
            qty = round(float(qty), 4)
            if qty > 0:                                   # 0 means "this dish does not use it"
                recipes.append({"ingredient_id": int(ing_id), "menu_item_id": int(item_id), "qty": qty})

    recipes.sort(key=lambda r: (r["ingredient_id"], r["menu_item_id"]))
    return {"recipes": recipes, "fits": fits}