import os
from decimal import Decimal
from pathlib import Path
from uuid import UUID

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.database import get_session
from app.fees import calculate_fee
from app.models import Customer, Recipient, Transfer
from app.schemas import (
    CustomerResponse,
    RecipientResponse,
    TransferCreate,
    TransferResponse,
    TransferStatus,
)


def create_app(prefix: str = "") -> FastAPI:
    application = FastAPI(title="Wiremit Transfers API", version="1.0.0")
    router = APIRouter(prefix=prefix)

    @application.exception_handler(RequestValidationError)
    async def validation_error_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        errors = [
            {"field": ".".join(str(part) for part in error["loc"]), "message": error["msg"]}
            for error in exc.errors()
        ]
        return JSONResponse(status_code=400, content={"detail": errors})

    @router.get("/health")
    def health(session: Session = Depends(get_session)) -> dict[str, str]:
        try:
            session.execute(text("SELECT 1"))
        except SQLAlchemyError as exc:
            raise HTTPException(status_code=503, detail="Database unavailable") from exc
        return {"status": "ok"}

    @router.get("/customers", response_model=list[CustomerResponse])
    def list_customers(session: Session = Depends(get_session)) -> list[Customer]:
        return list(session.scalars(select(Customer).order_by(Customer.name)).all())

    @router.get(
        "/customers/{customer_id}/recipients",
        response_model=list[RecipientResponse],
    )
    def list_customer_recipients(
        customer_id: UUID, session: Session = Depends(get_session)
    ) -> list[Recipient]:
        if session.get(Customer, customer_id) is None:
            raise HTTPException(status_code=404, detail="Customer not found")
        query = (
            select(Recipient)
            .where(Recipient.customer_id == customer_id)
            .order_by(Recipient.name)
        )
        return list(session.scalars(query).all())

    @router.post(
        "/transfers", response_model=TransferResponse, status_code=201
    )
    def create_transfer(
        body: TransferCreate, session: Session = Depends(get_session)
    ) -> Transfer:
        customer = session.get(Customer, body.customer_id)
        if customer is None:
            raise HTTPException(status_code=400, detail="Customer does not exist")

        recipient = session.execute(
            select(Recipient).where(
                Recipient.id == body.recipient_id,
                Recipient.customer_id == body.customer_id,
            )
        ).scalar_one_or_none()
        if recipient is None:
            raise HTTPException(
                status_code=400,
                detail="Recipient does not exist or does not belong to this customer",
            )

        fee = calculate_fee(body.amount)
        transfer = Transfer(
            customer_id=body.customer_id,
            recipient_id=body.recipient_id,
            amount=body.amount,
            fee=fee,
            total=(body.amount + fee).quantize(Decimal("0.01")),
            status=TransferStatus.PENDING.value,
        )
        session.add(transfer)
        session.commit()
        session.refresh(transfer)
        return transfer

    @router.get("/transfers/{transfer_id}", response_model=TransferResponse)
    def get_transfer(
        transfer_id: UUID, session: Session = Depends(get_session)
    ) -> Transfer:
        transfer = session.get(Transfer, transfer_id)
        if transfer is None:
            raise HTTPException(status_code=404, detail="Transfer not found")
        return transfer

    @router.patch(
        "/transfers/{transfer_id}/cancel", response_model=TransferResponse
    )
    def cancel_transfer(
        transfer_id: UUID, session: Session = Depends(get_session)
    ) -> Transfer:
        transfer = session.execute(
            select(Transfer)
            .where(Transfer.id == transfer_id)
            .with_for_update()
        ).scalar_one_or_none()
        if transfer is None:
            raise HTTPException(status_code=404, detail="Transfer not found")
        if transfer.status != TransferStatus.PENDING.value:
            raise HTTPException(
                status_code=409, detail="Only PENDING transfers can be cancelled"
            )

        transfer.status = TransferStatus.CANCELLED.value
        session.commit()
        session.refresh(transfer)
        return transfer

    @router.get(
        "/customers/{customer_id}/transfers",
        response_model=list[TransferResponse],
    )
    def list_customer_transfers(
        customer_id: UUID,
        status: TransferStatus | None = Query(default=None),
        session: Session = Depends(get_session),
    ) -> list[Transfer]:
        if session.get(Customer, customer_id) is None:
            raise HTTPException(status_code=404, detail="Customer not found")

        query = select(Transfer).where(Transfer.customer_id == customer_id)
        if status is not None:
            query = query.where(Transfer.status == status.value)
        query = query.order_by(Transfer.created_at.desc(), Transfer.id)
        return list(session.scalars(query).all())

    web_directory = Path(__file__).resolve().parent.parent / "web"
    application.include_router(router)
    application.mount(
        f"{prefix}/assets",
        StaticFiles(directory=web_directory / "assets"),
        name="web-assets",
    )
    application.get(
        f"{prefix}/",
        include_in_schema=False,
        response_class=FileResponse,
    )(lambda: FileResponse(web_directory / "index.html"))
    return application


app = create_app(prefix=os.getenv("API_PREFIX", "").rstrip("/"))
