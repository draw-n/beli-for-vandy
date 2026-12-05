"""Generate the committed OpenAPI schema from the FastAPI application."""

from __future__ import annotations

import json
import sys
from pathlib import Path


REPOSITORY_ROOT = Path(__file__).resolve().parents[1]
BACKEND_ROOT = REPOSITORY_ROOT / "backend"
OUTPUT_PATH = REPOSITORY_ROOT / "docs" / "api" / "openapi.json"


def main() -> int:
    sys.path.insert(0, str(BACKEND_ROOT))

    try:
        from main import app
    except ImportError as error:
        print(
            "Could not import the FastAPI application. "
            "Install backend/requirements.txt first.",
            file=sys.stderr,
        )
        raise SystemExit(1) from error

    schema = app.openapi()
    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(
        json.dumps(schema, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    relative_output = OUTPUT_PATH.relative_to(REPOSITORY_ROOT)
    print(f"Exported {len(schema['paths'])} API paths to {relative_output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
