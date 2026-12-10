# Wiremit Transfers

A take-home transfer service with a PostgreSQL database, validated FastAPI
endpoints, automated tests, Docker Compose, and a responsive Wiremit-inspired
sandbox dashboard.

**Live dashboard:** <https://axiomafrica.co.zw/wiremit/>

> This is a public, unauthenticated demo using synthetic `.test` data. It does
> not move real money and is not suitable for production use.

## What is included

| Brief task | Implementation |
| --- | --- |
| 1. Database | PostgreSQL schema, constraints, 3 customers, 4 recipients, 10 mixed-status transfers, and all 3 requested queries |
| 2. Fee | Exact decimal arithmetic, 3% rounded half-up to cents, $2 minimum, and tests for every expected amount |
| 3. API | Health, create, retrieve, cancel, customer history, plus customer/recipient reads needed by the dashboard |
| 4. Run anywhere | Dockerfile, local PostgreSQL/API Compose stack, environment example, and GitHub Actions checks |
| 5. Presentation | Copy/paste startup, API demo, cancellation, and SQL commands below |

I focused on DevOps and backend correctness and a clear transfer experience: fees and
totals are visible before submission, amounts are validated, and the sample
dashboard supports transfer tracking. The interface uses familiar Segoe UI
system typography and Wiremit's green accent without relying on remote font
downloads. A key design decision is storing USD as PostgreSQL `NUMERIC(12,2)`
and using Python `Decimal`, rather than binary floating-point arithmetic, for
money.

## Prerequisites

- Docker Desktop with Docker Compose v2, running
- Git, if cloning the repository
- Python 3.11+ only if running tests outside Docker

## Start from a fresh checkout (Windows PowerShell)

Run these commands from PowerShell:

```powershell
git clone https://github.com/n02215316k-ai/wiremit.git
Set-Location wiremit
Copy-Item .env.example .env
notepad .env
```

For local development, the example values work as-is. If you change
`POSTGRES_PASSWORD`, update the password in `DATABASE_URL` to match it. These
example credentials are for a database bound to your local Docker network only;
never reuse them on a public server.

Start the API and database, then check health:

```powershell
docker compose up --build -d
docker compose ps
Invoke-RestMethod http://127.0.0.1:8000/health
```

Open the dashboard at <http://127.0.0.1:8000/>. The database loads `schema.sql`
and its sample data the first time its volume is created. `docker compose ps`
shows the API and database health.

### Equivalent Bash commands

```bash
git clone https://github.com/n02215316k-ai/wiremit.git
cd wiremit
cp .env.example .env
docker compose up --build -d
docker compose ps
curl -i http://127.0.0.1:8000/health
```

Open <http://127.0.0.1:8000/> for the dashboard. The example database password
is for local development only.

## Test the API (PowerShell)

These commands use seeded customer Tariro Moyo and recipient Rudo Moyo:

```powershell
$base = "http://127.0.0.1:8000"
$customerId = "10000000-0000-4000-8000-000000000001"
$recipientId = "20000000-0000-4000-8000-000000000001"

# Create a $66.67 transfer. Expected: HTTP 201, fee $2.00, total $68.67.
$body = @{
    customerId = $customerId
    recipientId = $recipientId
    amount = "66.67"
} | ConvertTo-Json
$created = Invoke-RestMethod -Uri "$base/transfers" -Method Post `
    -ContentType "application/json" -Body $body
$created | Format-List
$transferId = $created.id

# Read the transfer you just created.
Invoke-RestMethod "$base/transfers/$transferId" | Format-List

# An amount below $10 must return HTTP 400.
$invalidBody = @{
    customerId = $customerId
    recipientId = $recipientId
    amount = "9.99"
} | ConvertTo-Json
try {
    Invoke-RestMethod -Uri "$base/transfers" -Method Post `
        -ContentType "application/json" -Body $invalidBody -ErrorAction Stop
    throw "Expected HTTP 400, but the invalid transfer was accepted."
} catch {
    if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 400) {
        Write-Host "PASS: invalid amount rejected with HTTP 400."
    } else {
        throw
    }
}

# Cancel the pending transfer. Expected: status CANCELLED.
Invoke-RestMethod -Uri "$base/transfers/$transferId/cancel" -Method Patch |
    Format-List

# A second cancellation must return HTTP 409.
try {
    Invoke-RestMethod -Uri "$base/transfers/$transferId/cancel" `
        -Method Patch -ErrorAction Stop
    throw "Expected HTTP 409, but the transfer was cancelled twice."
} catch {
    if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 409) {
        Write-Host "PASS: repeated cancellation rejected with HTTP 409."
    } else {
        throw
    }
}

# List this customer's pending transfers, newest first.
Invoke-RestMethod "$base/customers/$customerId/transfers?status=PENDING" |
    Format-Table id, recipientId, amount, fee, status, createdAt
```

The Bash equivalent for the happy path is:

```bash
BASE=http://127.0.0.1:8000
CUSTOMER_ID=10000000-0000-4000-8000-000000000001
RECIPIENT_ID=20000000-0000-4000-8000-000000000001
curl -i "$BASE/health"
curl -i -X POST "$BASE/transfers" \
  -H 'Content-Type: application/json' \
  -d "{\"customerId\":\"$CUSTOMER_ID\",\"recipientId\":\"$RECIPIENT_ID\",\"amount\":\"66.67\"}"
curl -i -X POST "$BASE/transfers" \
  -H 'Content-Type: application/json' \
  -d "{\"customerId\":\"$CUSTOMER_ID\",\"recipientId\":\"$RECIPIENT_ID\",\"amount\":\"9.99\"}"
```

The first POST returns **201 Created** with a pending transfer, fee `2.00`,
and total `68.67`. The invalid POST returns **400 Bad Request**.

## Run automated tests

The tests use an isolated in-memory SQLite database, so PostgreSQL or Docker
does not need to be running:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m pytest -q
```

Expected result: **12 passed**. To run tests on macOS/Linux:

```bash
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements-dev.txt
python -m pytest -q
```

GitHub Actions runs the Python tests, checks the dashboard JavaScript syntax,
and validates the Compose configuration on every push and pull request.

## Run the three SQL reports

`queries.sql` is mounted read-only into the local PostgreSQL container. Run all
three requested reports with:

```powershell
docker compose exec db psql -U wiremit -d wiremit -f /queries.sql
```

The reports show pending transfers older than one hour with both names, current
calendar-month totals per customer (all statuses, highest amount first), and
customers who have never sent a transfer. The monthly report includes customers
with zero transfers.

## API reference

| Method | Path | Expected behavior |
| --- | --- | --- |
| `GET` | `/health` | `{"status":"ok"}`; returns `503` if the database is unavailable |
| `GET` | `/customers` | Lists demo customer profiles for the dashboard |
| `GET` | `/customers/{id}/recipients` | Lists that customer's saved recipients |
| `POST` | `/transfers` | Validates customer, recipient ownership, and USD 10-1,000; creates `PENDING` (`201`) |
| `GET` | `/transfers/{id}` | Returns one transfer or `404` |
| `PATCH` | `/transfers/{id}/cancel` | Cancels a pending transfer; returns `409` if it is not pending |
| `GET` | `/customers/{id}/transfers?status=PENDING` | Lists a customer's transfers newest first, optionally filtered by status |

Request validation and invalid customer/recipient/amount errors return `400`.
Money is stored to two decimal places. The fee is 3% rounded half-up to cents,
with a USD 2.00 minimum.

## Reset local sample data

Schema and sample rows run only when PostgreSQL first initializes an empty
volume. To reset this **local development database only** and reload the sample
rows:

```powershell
docker compose down -v
docker compose up --build -d
```

`down -v` deletes the local Compose database volume and its contents. Do not
use it for a database containing data you need.

## VPS deployment

The live API is served at `https://axiomafrica.co.zw/wiremit/`, through the
existing Nginx Proxy Manager host. Its app container joins the existing
`proxy` and `backend` networks and publishes no host port. The VPS uses its
dedicated PostgreSQL database and a server-only `.env`; do not copy local
example credentials to the server.

## Presentation checklist

1. Start the service using the commands above and open the dashboard.
2. Create the `$66.67` transfer, submit `$9.99` to show the validation error,
   cancel the created transfer, and show that cancellation cannot be repeated.
3. Run `queries.sql` and explain the three result sets.
4. Explain the fixed-point fee calculation and the database constraint that
   enforces recipient/customer ownership.
5. With more time, i will add authentication and authorization, idempotency keys,
   PostgreSQL integration tests, pagination, and a real payment-provider
   workflow before handling real money.
