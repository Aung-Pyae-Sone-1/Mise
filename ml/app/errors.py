class DataError(ValueError):
    """The request is well-formed JSON, but the data cannot be used (too few days, gaps, duplicates)."""