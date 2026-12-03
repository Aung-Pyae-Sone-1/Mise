import pandas as pd
import pytest

from app.errors import DataError
from app.forecast import forecast
from tests.conftest import WEEKDAY_FACTOR

RECIPES = pd.DataFrame([{"ingredient_id": 1, "menu_item_id": 1, "qty": 100.0},
                        {"ingredient_id": 1, "menu_item_id": 2, "qty": 50.0}])


def day_of(result, iso):
    return next(d for d in result["days"] if d["day"].isoformat() == iso)


def item_qty(day, item_id):
    return next(i["qty"] for i in day["items"] if i["menu_item_id"] == item_id)


def test_same_weekday_average(make_history):
    result = forecast(make_history(), RECIPES, horizon_days=7)

    saturday = day_of(result, "2026-11-07")                 # a normal Saturday
    assert saturday["is_holiday"] is False
    assert item_qty(saturday, 1) == pytest.approx(10 * WEEKDAY_FACTOR[5], abs=1e-3)
    assert item_qty(saturday, 2) == pytest.approx(20 * WEEKDAY_FACTOR[5], abs=1e-3)


def test_holiday_factor_is_learned_and_applied(make_history):
    result = forecast(make_history(), RECIPES, horizon_days=40)

    assert result["holiday_factor"] == pytest.approx(1.5, abs=1e-3)
    holiday = day_of(result, "2026-12-05")                  # Thai holiday on a Saturday
    assert holiday["is_holiday"] is True
    assert item_qty(holiday, 1) == pytest.approx(10 * WEEKDAY_FACTOR[5] * 1.5, abs=1e-3)


def test_no_holiday_in_history_means_factor_one(make_history):
    history = make_history(start="2026-11-01", days=21)     # 1-21 Nov: no Thai holiday
    assert forecast(history, RECIPES, horizon_days=7)["holiday_factor"] == 1.0


def test_ingredient_forecast_is_items_times_recipe(make_history):
    result = forecast(make_history(), RECIPES, horizon_days=7)
    day = day_of(result, "2026-11-07")

    expected = 100 * item_qty(day, 1) + 50 * item_qty(day, 2)
    assert day["ingredients"][0]["qty"] == pytest.approx(expected, rel=1e-4)


def test_returns_one_entry_per_day_asked(make_history):
    assert len(forecast(make_history(), RECIPES, horizon_days=10)["days"]) == 10


def test_refuses_a_gap_in_the_history(make_history):
    history = make_history()
    history = history[history["day"] != pd.Timestamp("2026-10-15")]
    with pytest.raises(DataError, match="missing"):
        forecast(history, RECIPES, horizon_days=7)


def test_refuses_fewer_than_14_days(make_history):
    with pytest.raises(DataError, match="at least 14"):
        forecast(make_history(days=13), RECIPES, horizon_days=7)


def test_refuses_duplicate_recipe_rows(make_history):
    with pytest.raises(DataError, match="two rows"):
        forecast(make_history(), pd.concat([RECIPES, RECIPES]), horizon_days=7)