# Wiremit Transfers API

A small PostgreSQL-backed transfer service for the Graduate Trainee practical.
The implementation focuses on a carefully constrained data model, exact USD
fee arithmetic, and validated, tested backend endpoints.

## Run locally

```sh
cp .env.example .env
```

Set `POSTGRES_PASSWORD` to a local development password and make the password
in `DATABASE_URL` match it. Then start the API and PostgreSQL:

```sh
docker compose up --build -d
```

The API is bound to `127.0.0.1:8000` only. Check it with
`curl http://127.0.0.1:8000/health`. PostgreSQL loads `schema.sql` (including
sample data) when its data volume is first created. To reinitialize that
development database, run `docker compose down -v` and start it again; this
removes the local database volume.

## Run tests

```sh
python -m venv .venv
# Activate .venv, then:
pip install -r requirements-dev.txt
pytest -q
```

The API tests use an isolated in-memory SQLite database. Production and the
Compose service use PostgreSQL. Fee tests cover every expected amount from the
brief, including the minimum-fee boundary.

## Endpoints

- `GET /health`
- `POST /transfers` with `customerId`, `recipientId`, and a two-decimal `amount`
- `GET /transfers/{id}`
- `PATCH /transfers/{id}/cancel`
- `GET /customers/{id}/transfers?status=PENDING`

Invalid request fields return HTTP 400. A transfer is cancellable only while
its status is `PENDING`.

## SQL

`schema.sql` defines the tables, constraints, and ten sample transfers.
`queries.sql` contains the three requested reporting queries. The monthly
totals include transfers of every status, and customers with no transfers are
included in the monthly report with zero totals.

## VPS deployment

`docker-compose.vps.yml` runs only the API and joins the existing `proxy` and
`backend` Docker networks. It expects a dedicated `wiremit` database and user
on the server's shared PostgreSQL service, plus a server-side `.env` containing
`DATABASE_URL` and `API_PREFIX=/wiremit`. Apply `schema.sql` once to that
database before starting the API:

```sh
docker compose -f docker-compose.vps.yml up --build -d
```

No application port is published on the VPS. In Nginx Proxy Manager, add a
custom `/wiremit/` location to the existing `axiomafrica.co.zw` proxy host and
forward it to `wiremit-api:8000` without stripping the path prefix. Then test
`https://axiomafrica.co.zw/wiremit/health`. The route must be configured in
NPM before the public URL works.

## Assumptions and next steps

- USD values are limited to cents. Fees are 3% rounded half-up to cents, with
  a $2.00 minimum.
- The monthly report uses the current calendar month and includes every
  transfer status.
- Sample identities and addresses use reserved `.test` domains and are not
  real customer data.
- With more time, I would add PostgreSQL-backed integration tests, structured
  request logging, pagination for transfer listings, and authentication and
  idempotency before handling real transfers.
