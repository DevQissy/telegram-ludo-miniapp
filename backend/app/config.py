from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent.parent


class Settings(BaseSettings):
    bot_token: str = ""
    bot_username: str = "ludo_miniapp_bot"
    webapp_url: str = "http://localhost:5173"
    miniapp_short_name: str = ""
    host: str = "0.0.0.0"
    port: int = 8000
    database_path: str = str(BASE_DIR / "ludo.db")
    allow_dev_auth: bool = True
    run_bot: bool = False

    model_config = SettingsConfigDict(
        env_file=(str(BASE_DIR / ".env"), str(BASE_DIR / "backend" / ".env")),
        env_file_encoding="utf-8",
        extra="ignore",
    )


settings = Settings()
