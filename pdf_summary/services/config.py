import os
import re
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent.parent


@dataclass(frozen=True)
class Config:
    port: int = 5186
    base_url: str = "http://127.0.0.1:11434"
    model: str = "qwen3:4b-instruct-2507-q4_K_M"
    timeout: int = 180


def configuration(env=None, env_file=None):
    values = {}
    if env_file is not None and Path(env_file).exists():
        for line in Path(env_file).read_text(encoding="utf-8-sig").splitlines():
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            if "=" not in line:
                raise ValueError(".env는 KEY=VALUE 형식으로 작성해 주세요.")
            key, value = line.split("=", 1)
            if key.strip() in {"PDF_PORT", "OLLAMA_BASE_URL", "PDF_MODEL", "PDF_REQUEST_TIMEOUT"}:
                values[key.strip()] = value.strip().strip("\"'")
    values.update(os.environ if env is None else env)
    port = int(values.get("PDF_PORT", 5186))
    timeout = int(values.get("PDF_REQUEST_TIMEOUT", 180))
    if not 1024 <= port <= 65535 or not 1 <= timeout <= 300:
        raise ValueError("PDF_PORT 또는 PDF_REQUEST_TIMEOUT 범위를 확인해 주세요.")
    base = urlsplit(values.get("OLLAMA_BASE_URL", "http://127.0.0.1:11434"))
    if (base.scheme != "http" or base.hostname != "127.0.0.1" or base.username or base.password
            or base.path not in {"", "/"} or base.query or base.fragment):
        raise ValueError("Ollama 주소는 http://127.0.0.1:포트 형식만 지원합니다.")
    # Evaluate the port property to reject malformed ports before startup.
    if base.port is not None and not 1 <= base.port <= 65535:
        raise ValueError("Ollama 포트를 확인해 주세요.")
    model = values.get("PDF_MODEL", Config.model)
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.:/-]{0,159}", model) or "cloud" in model.lower():
        raise ValueError("다운로드한 로컬 텍스트 모델만 지정할 수 있습니다.")
    return Config(port, base.geturl().rstrip("/"), model, timeout)
