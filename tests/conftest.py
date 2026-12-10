from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.main import create_app
from app.database import get_session
from app.models import Base, Customer, Recipient


@pytest.fixture
def client():
    engine = create_engine(
        "sqlite+pysqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSession = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    Base.metadata.create_all(engine)

    def override_session():
        with TestingSession() as session:
            yield session

    app = create_app()
    app.dependency_overrides[get_session] = override_session
    with TestingSession() as session:
        customer = Customer(
            id=UUID("10000000-0000-4000-8000-000000000001"),
            name="Test Customer",
            email="customer@example.test",
        )
        recipient = Recipient(
            id=UUID("20000000-0000-4000-8000-000000000001"),
            customer_id=customer.id,
            name="Test Recipient",
            email="recipient@example.test",
        )
        other_customer = Customer(
            id=UUID("10000000-0000-4000-8000-000000000002"),
            name="Other Customer",
            email="other@example.test",
        )
        session.add_all([customer, recipient, other_customer])
        session.commit()

    with TestClient(app) as test_client:
        yield test_client

    engine.dispose()
