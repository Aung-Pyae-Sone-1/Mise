import os

import pandas as pd
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from .errors import DataError
from .forecast import forecast
from .learning import learn_recipes
from .schemas import ForecastRequest, ForecastResponse, LearnRequest, LearnResponse

# /docs, /redoc and /openapi.json describe every endpoint: handy locally. In the
# Docker image (MISE_ENV=production) they are switched off, so the live service
# does not hand out a map of itself.
DOCS = os.environ.get("MISE_ENV") != "production"

app = FastAPI(
    title="Mise ML service",
    docs_url="/docs" if DOCS else None,
    redoc_url="/redoc" if DOCS else None,
    openapi_url="/openapi.json" if DOCS else None,
)


@app.exception_handler(DataError)
def data_error_handler(request: Request, exc: DataError):
    return JSONResponse(status_code=422, content={"detail": str(exc)})


def _frame(rows, columns):
    return pd.DataFrame([r.model_dump() for r in rows], columns=columns)


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/learn-recipes", response_model=LearnResponse)
def learn(req: LearnRequest):
    usage = _frame(req.usage, ["ingredient_id", "day", "actual_use"])
    sales = _frame(req.sales, ["menu_item_id", "day", "qty"])
    return learn_recipes(usage, sales)


@app.post("/forecast", response_model=ForecastResponse)
def forecast_endpoint(req: ForecastRequest):
    sales = _frame(req.sales, ["menu_item_id", "day", "qty"])
    recipes = _frame(req.recipes, ["ingredient_id", "menu_item_id", "qty"])
    return forecast(sales, recipes, req.horizon_days)