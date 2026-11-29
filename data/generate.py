"""Synthetic data for the Mise demo restaurant: an Italian-style bistro, prices in euros."""

# name: (unit, cost per unit in euros, shelf life in days; None = no expiry tracked)
INGREDIENTS = {
    "ribeye beef":   ("g",   0.0300, 5),
    "minced beef":   ("g",   0.0100, 3),
    "spaghetti":     ("g",   0.0015, None),
    "tomato sauce":  ("g",   0.0020, 10),
    "pancetta":      ("g",   0.0140, 7),
    "eggs":          ("pcs", 0.30,   21),
    "parmesan":      ("g",   0.0220, 60),
    "mascarpone":    ("g",   0.0080, 10),
    "butter":        ("g",   0.0090, 30),
    "olive oil":     ("ml",  0.0080, None),
    "garlic":        ("g",   0.0060, 30),
    "red wine":      ("ml",  0.0050, None),
    "beer":          ("pcs", 0.90,   None),
    "coffee beans":  ("g",   0.0220, None),
    "bottled water": ("pcs", 0.25,   None),
}

# name: (price in euros, {ingredient: quantity per serving})
MENU = {
    "Ribeye Steak 200 g":  (22.00, {"ribeye beef": 200, "butter": 15, "garlic": 4, "olive oil": 8}),
    "Ribeye Steak 300 g":  (29.00, {"ribeye beef": 300, "butter": 20, "garlic": 6, "olive oil": 12}),
    "Spaghetti Bolognese": (13.00, {"spaghetti": 100, "minced beef": 120, "tomato sauce": 150,
                                    "parmesan": 10, "olive oil": 10, "garlic": 5, "red wine": 50}),
    "Spaghetti Carbonara": (14.00, {"spaghetti": 100, "pancetta": 60, "eggs": 2, "parmesan": 25}),
    "Tiramisu":            (7.00,  {"mascarpone": 100, "eggs": 1, "coffee beans": 12}),
    "House Red, glass":    (6.00,  {"red wine": 150}),
    "House Red, bottle":   (26.00, {"red wine": 750}),
    "Beer":                (5.00,  {"beer": 1}),
    "Espresso":            (2.00,  {"coffee beans": 9}),
    "Americano":           (2.50,  {"coffee beans": 18}),
    "Water":               (2.50,  {"bottled water": 1}),
}

# every ingredient used in a recipe must be defined above
for item, (price, recipe) in MENU.items():
    for name in recipe:
        assert name in INGREDIENTS, f"{item} uses unknown ingredient: {name}"


def cost_per_serving(recipe):
    return sum(INGREDIENTS[name][1] * qty for name, qty in recipe.items())


if __name__ == "__main__":
    for item, (price, recipe) in MENU.items():
        cost = cost_per_serving(recipe)
        margin = (price - cost) / price * 100
        print(f"{item:<22} price {price:>6.2f}  cost {cost:>5.2f}  margin {margin:>4.0f}%")