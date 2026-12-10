from decimal import Decimal

import pytest

from app.fees import calculate_fee


@pytest.mark.parametrize(
    ("amount", "expected"),
    [
        ("10.00", "2.00"),
        ("50.00", "2.00"),
        ("66.67", "2.00"),
        ("100.00", "3.00"),
        ("1000.00", "30.00"),
    ],
)
def test_calculate_fee_uses_three_percent_and_two_dollar_minimum(amount, expected):
    assert calculate_fee(Decimal(amount)) == Decimal(expected)


def test_calculate_fee_rejects_non_finite_amounts():
    with pytest.raises(ValueError):
        calculate_fee(Decimal("NaN"))
