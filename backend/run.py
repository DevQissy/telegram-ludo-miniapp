from __future__ import annotations

import asyncio
import logging
import uvicorn

from app.bot import start_bot_polling
from app.config import settings
from app.main import app

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)


async def main() -> None:
    config = uvicorn.Config(
        app,
        host=settings.host,
        port=settings.port,
        log_level="info",
    )
    server = uvicorn.Server(config)

    tasks = [asyncio.create_task(server.serve())]
    if settings.run_bot:
        tasks.append(asyncio.create_task(start_bot_polling()))

    done, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
    for task in pending:
        task.cancel()
    for task in done:
        exc = task.exception()
        if exc:
            raise exc


if __name__ == "__main__":
    asyncio.run(main())
