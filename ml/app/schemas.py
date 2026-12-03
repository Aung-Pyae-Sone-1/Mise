from datetime import date

from pydantic import BaseModel, Field

MAX_ROWS = 100_000   # cap the request size, so one call cannot eat all the memory


class UsageRow(BaseModel):
    ingredient_id: int
    day: date
    actual_use: float = Field(ge=0, allow_inf_nan=False)


class SalesRow(BaseModel):
    menu_item_id: int
    day: date
    qty: float = Field(ge=0, allow_inf_nan=False)


class RecipeRow(BaseModel):
    ingredient_id: int
    menu_item_id: int
    qty: float = Field(ge=0, allow_inf_nan=False)


# ---- POST /learn-recipes ----------------------------------------------------

class LearnRequest(BaseModel):
    usage: list[UsageRow] = Field(min_length=1, max_length=MAX_ROWS)
    sales: list[SalesRow] = Field(min_length=1, max_length=MAX_ROWS)


class IngredientFit(BaseModel):
    ingredient_id: int
    days_used: int
    rmse: float          # typical daily miss, in the ingredient's own unit


class LearnResponse(BaseModel):
    recipes: list[RecipeRow]
    fits: list[IngredientFit]


# ---- POST /forecast ---------------------------------------------------------

class ForecastRequest(BaseModel):
    sales: list[SalesRow] = Field(min_length=1, max_length=MAX_ROWS)
    recipes: list[RecipeRow] = Field(min_length=1, max_length=MAX_ROWS)
    horizon_days: int = Field(default=7, ge=1, le=60)


class ItemForecast(BaseModel):
    menu_item_id: int
    qty: float


class IngredientForecast(BaseModel):
    ingredient_id: int
    qty: float


class DayForecast(BaseModel):
    day: date
    is_holiday: bool
    items: list[ItemForecast]
    ingredients: list[IngredientForecast]


class ForecastResponse(BaseModel):
    holiday_factor: float
    days: list[DayForecast]