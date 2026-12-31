from collections.abc import Generator
from functools import lru_cache

from sqlalchemy import Engine
from sqlmodel import Session, SQLModel, create_engine

from app.core.config import get_settings


def normalize_database_url(database_url: str) -> str:
    """Normalize Neon/Render postgres URLs to use the installed psycopg v3 driver."""
    if database_url.startswith("postgres://"):
        return "postgresql+psycopg://" + database_url[len("postgres://") :]
    if database_url.startswith("postgresql://"):
        return "postgresql+psycopg://" + database_url[len("postgresql://") :]
    return database_url


@lru_cache(maxsize=4)
def _build_engine(database_url: str, sql_echo: bool) -> Engine:
    normalized = normalize_database_url(database_url)
    connect_args: dict[str, object] = {}
    engine_kwargs: dict[str, object] = {"echo": sql_echo}
    if normalized.startswith("sqlite"):
        connect_args["check_same_thread"] = False
    else:
        # Neon suspends idle compute; pre-ping + recycle prevent stale sockets,
        # and explicit pool limits keep burst requests from hanging indefinitely.
        engine_kwargs["pool_pre_ping"] = True
        engine_kwargs["pool_recycle"] = 300
        engine_kwargs["pool_size"] = 5
        engine_kwargs["max_overflow"] = 10
        engine_kwargs["pool_timeout"] = 15
    return create_engine(normalized, connect_args=connect_args, **engine_kwargs)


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
