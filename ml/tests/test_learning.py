import pandas as pd
import pytest

from app.errors import DataError
from app.learning import MIN_DAYS, learn_recipes
from tests.conftest import TRUE_RECIPES


def as_dict(result):
    return {(r["ingredient_id"], r["menu_item_id"]): r["qty"] for r in result["recipes"]}


def test_recovers_true_recipes_without_noise(make_learning_data):
    usage, sales = make_learning_data(days=60)
    got = as_dict(learn_recipes(usage, sales))

    for ing, recipe in TRUE_RECIPES.items():
        for item, qty in recipe.items():
            assert got[(ing, item)] == pytest.approx(qty, abs=1e-3)
    assert len(got) == 4          # and nothing else: dishes that do not use it stay out


def test_close_to_true_recipes_with_noise(make_learning_data):
    # 2% daily noise. Over 40 random seeds the worst miss was 8% at 120 days, so 12% is a safe limit.
    usage, sales = make_learning_data(days=120, noise=0.02)
    got = as_dict(learn_recipes(usage, sales))

    for ing, recipe in TRUE_RECIPES.items():
        for item, qty in recipe.items():
            assert got[(ing, item)] == pytest.approx(qty, rel=0.12)


def test_response_never_contains_a_negative_quantity(make_learning_data):
    # A recipe quantity below zero is impossible. Noisy data pushes the unused dishes towards
    # small negative values, so try ten seeds. (This checks the promise, not the method:
    # on data like this, plain least squares gives almost the same answers.)
    for seed in range(10):
        usage, sales = make_learning_data(days=60, noise=0.10, seed=seed)
        assert all(r["qty"] > 0 for r in learn_recipes(usage, sales)["recipes"])


def test_refuses_fewer_than_28_days(make_learning_data):
    usage, sales = make_learning_data(days=MIN_DAYS - 1)
    with pytest.raises(DataError, match="at least 28"):
        learn_recipes(usage, sales)


def test_accepts_exactly_28_days(make_learning_data):
    usage, sales = make_learning_data(days=MIN_DAYS)
    assert learn_recipes(usage, sales)["fits"][0]["days_used"] == MIN_DAYS


def test_refuses_usage_day_without_sales(make_learning_data):
    usage, sales = make_learning_data(days=40)
    sales = sales[sales["day"] != sales["day"].max()]
    with pytest.raises(DataError, match="no sales rows"):
        learn_recipes(usage, sales)


def test_refuses_duplicate_usage_rows(make_learning_data):
    usage, sales = make_learning_data(days=40)
    usage = pd.concat([usage, usage.iloc[[0]]], ignore_index=True)
    with pytest.raises(DataError, match="two rows"):
        learn_recipes(usage, sales)