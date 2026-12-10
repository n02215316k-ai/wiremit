from uuid import UUID

from fastapi.testclient import TestClient

from app.main import create_app


CUSTOMER_ID = "10000000-0000-4000-8000-000000000001"
RECIPIENT_ID = "20000000-0000-4000-8000-000000000001"


def test_create_transfer_returns_fee_total_and_pending_status(client):
    response = client.post(
        "/transfers",
        json={
            "customerId": CUSTOMER_ID,
            "recipientId": RECIPIENT_ID,
            "amount": "100.00",
        },
    )

    assert response.status_code == 201
    transfer = response.json()
    assert transfer["amount"] == "100.00"
    assert transfer["fee"] == "3.00"
    assert transfer["total"] == "103.00"
    assert transfer["status"] == "PENDING"

    fetched = client.get(f"/transfers/{transfer['id']}")
    assert fetched.status_code == 200
    assert fetched.json()["id"] == transfer["id"]


def test_invalid_amount_returns_clear_bad_request(client):
    response = client.post(
        "/transfers",
        json={
            "customerId": CUSTOMER_ID,
            "recipientId": RECIPIENT_ID,
            "amount": "9.99",
        },
    )

    assert response.status_code == 400
    assert "detail" in response.json()


def test_recipient_from_another_customer_is_rejected(client):
    response = client.post(
        "/transfers",
        json={
            "customerId": "10000000-0000-4000-8000-000000000002",
            "recipientId": RECIPIENT_ID,
            "amount": "10.00",
        },
    )

    assert response.status_code == 400
    assert response.json()["detail"] == (
        "Recipient does not exist or does not belong to this customer"
    )


def test_cancel_pending_transfer_and_conflict_on_second_cancel(client):
    created = client.post(
        "/transfers",
        json={
            "customerId": CUSTOMER_ID,
            "recipientId": RECIPIENT_ID,
            "amount": "10.00",
        },
    ).json()
    transfer_id = UUID(created["id"])

    cancelled = client.patch(f"/transfers/{transfer_id}/cancel")
    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "CANCELLED"

    conflict = client.patch(f"/transfers/{transfer_id}/cancel")
    assert conflict.status_code == 409


def test_customers_and_saved_recipients_are_available_to_the_dashboard(client):
    customers = client.get("/customers")
    assert customers.status_code == 200
    assert [customer["name"] for customer in customers.json()] == [
        "Other Customer",
        "Test Customer",
    ]

    recipients = client.get(f"/customers/{CUSTOMER_ID}/recipients")
    assert recipients.status_code == 200
    assert recipients.json()[0]["name"] == "Test Recipient"

    missing = client.get(
        "/customers/10000000-0000-4000-8000-000000000099/recipients"
    )
    assert missing.status_code == 404


def test_dashboard_and_assets_are_served_under_the_configured_prefix():
    with TestClient(create_app(prefix="/wiremit")) as client:
        dashboard = client.get("/wiremit/")
        assert dashboard.status_code == 200
        assert "Wiremit" in dashboard.text

        stylesheet = client.get("/wiremit/assets/styles.css")
        assert stylesheet.status_code == 200
        assert "--brand-green" in stylesheet.text
