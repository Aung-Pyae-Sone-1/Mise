import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def rows(df):
    out = df.copy()
    out["day"] = out["day"].dt.strftime("%Y-%m-%d")
    return out.to_dict("records")


def test_health():
    assert client.get("/health").json() == {"status": "ok"}


def test_learn_recipes_end_to_end(make_learning_data):
    usage, sales = make_learning_data(days=40)
    r = client.post("/learn-recipes", json={"usage": rows(usage), "sales": rows(sales)})

    assert r.status_code == 200
    body = r.json()
    got = {(x["ingredient_id"], x["menu_item_id"]): x["qty"] for x in body["recipes"]}
    assert got[(1, 2)] == pytest.approx(300.0, abs=1e-2)
    assert {f["ingredient_id"] for f in body["fits"]} == {1, 2}


def test_learn_recipes_too_few_days_is_422(make_learning_data):
    usage, sales = make_learning_data(days=10)
    r = client.post("/learn-recipes", json={"usage": rows(usage), "sales": rows(sales)})

    assert r.status_code == 422
    assert "at least 28" in r.json()["detail"]


def test_learn_recipes_rejects_negative_usage(make_learning_data):
    usage, sales = make_learning_data(days=40)
    bad = rows(usage)
    bad[0]["actual_use"] = -5
    assert client.post("/learn-recipes", json={"usage": bad, "sales": rows(sales)}).status_code == 422


def test_learn_recipes_rejects_empty_lists():
    assert client.post("/learn-recipes", json={"usage": [], "sales": []}).status_code == 422


def test_forecast_end_to_end(make_history):
    body = {"sales": rows(make_history()),
            "recipes": [{"ingredient_id": 1, "menu_item_id": 1, "qty": 100.0}],
            "horizon_days": 5}
    r = client.post("/forecast", json=body)

    assert r.status_code == 200
    out = r.json()
    assert len(out["days"]) == 5
    assert out["days"][0]["day"] == "2026-11-05"
    assert out["days"][0]["ingredients"][0]["ingredient_id"] == 1


def test_forecast_horizon_is_limited(make_history):
    body = {"sales": rows(make_history()),
            "recipes": [{"ingredient_id": 1, "menu_item_id": 1, "qty": 100.0}],
            "horizon_days": 500}
    assert client.post("/forecast", json=body).status_code == 422

def test_docs_are_on_by_default():
    # locally the interactive docs help; MISE_ENV is not set in the tests
    assert client.get("/docs").status_code == 200
    assert client.get("/openapi.json").status_code == 200


def test_docs_are_off_in_production(monkeypatch):
    # the Docker image sets MISE_ENV=production; the setting is read when the app is made
    import importlib

    import app.main as main

    monkeypatch.setenv("MISE_ENV", "production")
    try:
        prod = TestClient(importlib.reload(main).app)
        for path in ("/docs", "/redoc", "/openapi.json"):
            assert prod.get(path).status_code == 404, path
        assert prod.get("/health").json() == {"status": "ok"}  # the service itself still works
    finally:
        monkeypatch.delenv("MISE_ENV")
        importlib.reload(main)
