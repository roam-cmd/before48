from collections.abc import Generator
from functools import lru_cache

from sqlalchemy import Engine
from sqlmodel import Session, SQLModel, create_engine

from app.core.config import get_settings


@lru_cache(maxsize=4)
def _build_engine(database_url: str, sql_echo: bool) -> Engine:
    connect_args: dict[str, object] = {}
    if database_url.startswith("sqlite"):
        connect_args["check_same_thread"] = False
    return create_engine(database_url, echo=sql_echo, connect_args=connect_args)


def get_engine() -> Engine:
    """Return a lazily constructed SQLModel engine for the active settings."""
    settings = get_settings()
    return _build_engine(settings.database_url, settings.sql_echo)


def get_session() -> Generator[Session, None, None]:
    """Yield a database session per request."""
    with Session(get_engine()) as session:
        yield session


def init_db() -> None:
    """Create all SQLModel tables (intended for local smoke checks/tests)."""
    import app.models  # noqa: F401

    SQLModel.metadata.create_all(get_engine())
