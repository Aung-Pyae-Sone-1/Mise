import holidays
import pandas as pd

from .errors import DataError

MIN_HISTORY_DAYS = 14   # every weekday at least twice


def _fit_baseline(S: pd.DataFrame, is_hol):
    """Same-weekday average (holidays left out) and the holiday factor seen in the history."""
    hol = pd.Series([is_hol(d) for d in S.index], index=S.index)
    wd = pd.Series(S.index.day_of_week, index=S.index)            # 0 = Monday

    base = S[~hol].groupby(wd[~hol]).mean()                     # weekday x item
    if len(base) < 7:
        raise DataError("every weekday needs at least one non-holiday day of history")

    factor = 1.0                                                # no holiday seen = no uplift
    if hol.any():
        expected = base.loc[wd[hol]].sum(axis=1).to_numpy()     # what the weekday average predicts
        actual = S[hol].sum(axis=1).to_numpy()
        ok = expected > 0
        if ok.any():
            factor = float((actual[ok] / expected[ok]).mean())
    return base, factor


def forecast(sales: pd.DataFrame, recipes: pd.DataFrame, horizon_days: int) -> dict:
    """Same-weekday average x holiday factor, then turned into ingredient use with the recipes.

    sales:   columns menu_item_id, day, qty
    recipes: columns ingredient_id, menu_item_id, qty (grams, ml or pieces per serving)
    """
    if recipes.duplicated(["ingredient_id", "menu_item_id"]).any():
        raise DataError("recipes has two rows for the same ingredient and menu item")

    sales = sales.assign(day=pd.to_datetime(sales["day"]))
    S = (sales.pivot_table(index="day", columns="menu_item_id", values="qty",
                           aggfunc="sum", fill_value=0)
              .astype(float).sort_index())

    gaps = pd.date_range(S.index.min(), S.index.max()).difference(S.index)
    if len(gaps):
        raise DataError(f"{len(gaps)} day(s) missing from the sales history, first: {gaps[0].date()}")
    if len(S) < MIN_HISTORY_DAYS:
        raise DataError(f"{len(S)} days of sales history, need at least {MIN_HISTORY_DAYS}")

    future = pd.date_range(S.index.max() + pd.Timedelta(days=1), periods=horizon_days)
    thai = holidays.Thailand(years=range(S.index.min().year, future[-1].year + 1))
    is_hol = lambda ts: ts.date() in thai

    base, factor = _fit_baseline(S, is_hol)

    # sales forecast: days x items
    F = pd.DataFrame([base.loc[d.day_of_week] * (factor if is_hol(d) else 1.0) for d in future],
                     index=future)

    # ingredient forecast: days x ingredients (items without sales history get 0)
    R = (recipes.pivot_table(index="ingredient_id", columns="menu_item_id", values="qty",
                             aggfunc="sum", fill_value=0)
                .reindex(columns=F.columns, fill_value=0).astype(float))
    U = F @ R.T

    days = []
    for d in future:
        days.append({
            "day": d.date(),
            "is_holiday": is_hol(d),
            "items": [{"menu_item_id": int(i), "qty": round(float(q), 3)} for i, q in F.loc[d].items()],
            "ingredients": [{"ingredient_id": int(i), "qty": round(float(q), 3)} for i, q in U.loc[d].items()],
        })
    return {"holiday_factor": round(factor, 4), "days": days}