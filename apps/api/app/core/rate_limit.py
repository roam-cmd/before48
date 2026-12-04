from fastapi import Request
from slowapi import Limiter
from slowapi.util import get_remote_address


def _rate_limit_key(request: Request) -> str:
    device_id = request.headers.get("X-Device-Id")
    if device_id:
        return f"device:{device_id.strip()}"
    return get_remote_address(request)


limiter = Limiter(key_func=_rate_limit_key)
