from controllers.auth import session_cookie_name
from controllers.session import csrf_token_for_session


def session_token_for(user_id: str = "owner-uuid") -> str:
    return f"test-session-token-for-{user_id}"


def session_cookie_headers(user_id: str = "owner-uuid") -> dict[str, str]:
    return session_headers_for_token(session_token_for(user_id))


def session_headers_for_token(token: str) -> dict[str, str]:
    return {
        "Cookie": f"{session_cookie_name()}={token}",
        "Origin": "http://localhost:4200",
        "X-CSRF-Token": csrf_token_for_session(token),
    }
