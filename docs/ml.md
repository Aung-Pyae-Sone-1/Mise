# ML service: recipe learning and forecast

Python in `ml/`: a notebook that builds and grades the method (`01_recipe_learning.ipynb`), and a small FastAPI service that wraps it (`ml/app/`).

Built in Phase 2. Phase 3 connected recipe learning to the web app, and Phase 6 the forecast (see [Used by the web app](#used-by-the-web-app)). The service itself did not change in Phase 6.

The service never touches the database. The web app sends it rows as JSON and gets results back. Setup is in the [README](../README.md#3-ml-service).

## How recipes are learned

For each ingredient and each day, the real use is worked out from the stock records:

```
actual_use = yesterday's count + deliveries + adjustments (negative when stock is thrown away or lost) − today's count
```

In the app this comes from the SQL view `v_daily_usage` (see [db.md](db.md#daily-usage-view-migration-015)).

Then, for each ingredient on its own, non-negative least squares (`scipy.optimize.nnls`) finds the quantity per serving of each menu item that best explains the daily use from daily sales. It never returns a negative quantity. The first day has no yesterday, so 55 of the 56 demo days are used.

Known limits: dishes that always sell together cannot be told apart, and too few days of data give noisy numbers.

## Results on the demo data

The demo data has known true recipes (`data/answer_key.json`), so the result can be graded. Measured on the committed demo data (18 October to 12 December 2026).

| Check | Result |
|---|---|
| Real use ÷ recipe use before learning (ribeye beef, minced beef, pancetta) | 1.07 / 1.14 / 1.20; every other ingredient within 0.6% of 1.00 |
| Hidden over-portions found (true → learned) | Ribeye 300 g beef +12% → +13.2%; Bolognese minced beef +15% → +11.1%; Carbonara pancetta +20% → +19.6% |
| Error over the 28 real recipe rows | Mean 3.0%, worst 9.7% |
| False rows (true quantity is 0, learned above 0.5) | 13 |
| Forecast error per item per day, last 14 days | 20.6%, against 30.1% for a plain average; the best possible with this noise is about 19.2%. These 14 days hold 3 public holidays |

The 200 g ribeye is learned about 4% too low, because its sales rise and fall with the 300 g steak, which makes the two hard to separate.

## Noise cutoff

The service returns every non-zero value: 62 rows for 28 real recipe lines. The rest is small noise.

Decided in Phase 3: the web app keeps a learned value only if the dish explains at least 5% of the ingredient's use:

```
share = (quantity per serving × servings sold) ÷ ingredient used
```

On the demo data real lines explain 9.0% or more and noise 1.6% or less, so the cutoff keeps all 28 real values and none of the 34 noise values. If a recipe changes, the owner updates it by hand.

## Forecast

```
forecast sales of an item = average of the same weekday (holidays left out) × holiday factor
```

The holiday factor is estimated from the history (1.31 on the demo data; the generator used 1.30), or 1.0 if the history has no holiday. Thai public holidays come from the `holidays` package. Ingredient needs are the item forecast × the recipes.

## Endpoints

| Endpoint | Input | Output |
|---|---|---|
| `GET /health` | None | `{"status": "ok"}` |
| `POST /learn-recipes` | Daily actual usage per ingredient, daily sales per item | `recipes`: learned quantity per serving for each ingredient and item; `fits`: days used and typical daily miss per ingredient |
| `POST /forecast` | Sales history, recipes, `horizon_days` (1 to 60, default 7) | The `holiday_factor` used, and for each future day: whether it is a holiday, forecast sales per item, forecast need per ingredient |

The service refuses bad data with a 422 and a plain message.

The interactive pages (`/docs`, `/redoc`, `/openapi.json`) are on by default and off when `MISE_ENV=production`, which the Docker image sets: the live service shows no list of its endpoints.
- `/learn-recipes`: under 28 days of usage, duplicate usage rows, usage days without sales, negative or non-numeric values. It does not check for missing days.
- `/forecast`: under 14 days of sales, missing days, duplicate recipe rows, negative or non-numeric values.

The notebook's data posted to the running API gives the same answers as the notebook, to within 0.001.

## Used by the web app

`POST /api/recipes/learn` (owner only) does this:

1. Reads `v_daily_usage` and daily sales for the business.
2. Leaves out, and reports, days with negative usage, days without sales, and ingredients with fewer than 28 good days.
3. Calls `/learn-recipes` (address in `ML_SERVICE_URL`, 60-second timeout). On Cloud Run the call carries a Google ID token, because the service is private there ([backend.md](backend.md#calling-the-private-ml-service)).
4. Applies the 5% noise cutoff.
5. Saves `learned_qty`, replacing the previous run completely, in one transaction.

If the service is down the route answers 503; if it refuses the data, 422. Either way nothing changes. Through the app the demo data gives 28 saved values with the same drift as the notebook: +13.2% / +11.1% / +19.6%.

**The forecast** (Phase 6) is read by the Inventory, ingredient and home pages ([backend.md](backend.md#forecast)):

1. The web app sends the latest **unbroken** run of days with sales (at most 56 days, active dishes only), because `/forecast` refuses missing days and a missing day filled with 0 would pretend nothing was sold. Fewer than 14 days in a row: no call.
2. Recipes are the real amount per serving: learned where found, else typed in.
3. It asks for 14 days (`horizon_days`), starting the day after the last uploaded sales day, with a 5-second timeout.
4. From the use per ingredient per day, the web app counts the whole days the current stock covers. Under 3 days is the red "will run out" level, a rule, not ML.

If the service is off or refuses the data, the pages say "Forecast unavailable" and still load.

## Tests

From the project folder. `pytest` runs 24 tests (needs `requirements-dev.txt`).

```
cd ml
pytest
```
