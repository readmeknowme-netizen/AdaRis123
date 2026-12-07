import os
import shutil
import subprocess
import tempfile
from datetime import datetime
from pathlib import Path

from django.conf import settings
from django.db import connections
from django.http import FileResponse, JsonResponse
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView


class TemporaryBackupResponse(FileResponse):
    """Отдаёт SQL-файл и удаляет временную копию после отправки."""

    def __init__(self, file_object, backup_path, **kwargs):
        self.backup_path = backup_path
        super().__init__(file_object, **kwargs)

    def close(self):
        try:
            super().close()
        finally:
            try:
                os.remove(self.backup_path)
            except FileNotFoundError:
                pass


class DatabaseBackupView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if getattr(request.user, "role", None) != "admin":
            return JsonResponse(
                {"detail": "Доступ разрешён только администратору."},
                status=403,
            )

        database = connections["default"].settings_dict

        if database.get("ENGINE") != "django.db.backends.postgresql":
            return JsonResponse(
                {"detail": "Резервное копирование настроено для PostgreSQL."},
                status=503,
            )

        pg_dump = os.environ.get("PG_DUMP_PATH") or shutil.which("pg_dump")

        if not pg_dump:
            windows_pg_dump = Path(
                r"C:\Program Files\PostgreSQL\19\bin\pg_dump.exe"
            )
            if windows_pg_dump.is_file():
                pg_dump = str(windows_pg_dump)

        if not pg_dump:
            return JsonResponse(
                {
                    "detail": (
                        "Не найден pg_dump. Укажите путь в переменной "
                        "окружения PG_DUMP_PATH."
                    )
                },
                status=503,
            )

        temporary_file = tempfile.NamedTemporaryFile(
            prefix="aos-db-backup-",
            suffix=".sql",
            delete=False,
        )
        backup_path = temporary_file.name
        temporary_file.close()

        command = [
            pg_dump,
            "--host", database.get("HOST") or "localhost",
            "--port", str(database.get("PORT") or "5432"),
            "--username", database["USER"],
            "--dbname", database["NAME"],
            "--no-password",
            "--no-owner",
            "--no-privileges",
            "--encoding=UTF8",
            "--format=plain",
            "--file", backup_path,
        ]

        environment = os.environ.copy()
        environment["PGPASSWORD"] = database.get("PASSWORD", "")

        try:
            subprocess.run(
                command,
                env=environment,
                check=True,
                capture_output=True,
                timeout=300,
            )

            download_name = (
                f"aos-backup-{datetime.now().strftime('%Y-%m-%d_%H-%M-%S')}.sql"
            )

            backup_file = open(backup_path, "rb")
            response = TemporaryBackupResponse(
                backup_file,
                backup_path,
                as_attachment=True,
                filename=download_name,
                content_type="application/sql",
            )
            response["Cache-Control"] = "no-store"
            return response

        except subprocess.TimeoutExpired:
            self._remove_file(backup_path)
            return JsonResponse(
                {"detail": "Создание копии заняло слишком много времени."},
                status=504,
            )

        except (OSError, subprocess.CalledProcessError):
            self._remove_file(backup_path)
            return JsonResponse(
                {"detail": "Не удалось создать резервную копию базы."},
                status=500,
            )

    @staticmethod
    def _remove_file(path):
        try:
            os.remove(path)
        except FileNotFoundError:
            pass
