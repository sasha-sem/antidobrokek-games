from __future__ import annotations

import hashlib
import json
import uuid
import zipfile
from pathlib import Path

from .manifest import validate_manifest


def export_player_pack(admin_path: Path, output: Path) -> None:
    output = output.resolve()
    if admin_path.resolve() == output:
        raise ValueError("Выберите отдельный файл для пака игрока")
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary = output.with_name(f".{output.name}.{uuid.uuid4().hex}.tmp")
    try:
        with zipfile.ZipFile(admin_path) as admin:
            with admin.open("manifest.json") as manifest_file:
                manifest = json.loads(manifest_file.read(1024 * 1024))
            validate_manifest(manifest)
            questions = sorted(manifest["questions"], key=lambda question: question["position"])
            with zipfile.ZipFile(temporary, "w", compression=zipfile.ZIP_STORED) as player:
                player.writestr(
                    "player-pack.json",
                    json.dumps({
                        "schema_version": 1,
                        "pack_id": manifest["pack_id"],
                        "sha256": [question["sha256"] for question in questions],
                    }),
                )
                for question in questions:
                    entry = admin.getinfo(question["media_path"])
                    if entry.file_size != question["size_bytes"]:
                        raise ValueError(f"Размер видео №{question['position']} не совпадает")
                    digest = hashlib.sha256()
                    with admin.open(entry) as source, player.open(
                        f"videos/{question['position']}.mp4", "w"
                    ) as target:
                        while chunk := source.read(1024 * 1024):
                            digest.update(chunk)
                            target.write(chunk)
                    if digest.hexdigest() != question["sha256"]:
                        raise ValueError(f"SHA-256 видео №{question['position']} не совпадает")
        temporary.replace(output)
    except (KeyError, zipfile.BadZipFile) as exc:
        raise ValueError("Нужен действительный ZIP-пак администратора") from exc
    finally:
        temporary.unlink(missing_ok=True)
