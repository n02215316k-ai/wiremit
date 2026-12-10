from decimal import Decimal, ROUND_HALF_UP


CENT = Decimal("0.01")
MINIMUM_FEE = Decimal("2.00")
FEE_RATE = Decimal("0.03")


def calculate_fee(amount: Decimal) -> Decimal:
    """Return 3% of the amount, rounded to cents, with a $2.00 minimum."""
    amount = Decimal(str(amount))
    if not amount.is_finite() or amount < 0:
        raise ValueError("amount must be a finite, non-negative value")
    percentage_fee = (amount * FEE_RATE).quantize(CENT, rounding=ROUND_HALF_UP)
    return max(percentage_fee, MINIMUM_FEE)
