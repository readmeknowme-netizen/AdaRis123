from uuid import uuid4

from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.db import transaction
from django.http import Http404
from django.utils import timezone

from PIL import Image, UnidentifiedImageError

from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .deadlines import is_task_closed_for_student
from .models import Result, Task, TaskAttempt
from .views import get_locked_topic_ids


MAX_SCREENSHOT_SIZE = 5 * 1024 * 1024
ALLOWED_SCREENSHOT_FORMATS = {
    "JPEG": ".jpg",
    "PNG": ".png",
    "WEBP": ".webp",
}


def get_student_task_or_404(request, task_id):
    try:
        task = Task.objects.select_related(
            "topic",
            "topic__module",
        ).get(id=task_id)
    except Task.DoesNotExist:
        raise Http404

    if request.user.role in ("teacher", "admin"):
        return task

    if not task.topic.is_available:
        raise Http404

    if task.topic_id in get_locked_topic_ids(request.user):
        raise Http404

    # По истечении дедлайна задание остаётся доступным для просмотра.
    # Отправка ответа и загрузка скриншота отдельно проверяются.
    return task


def normalize_commands(value):
    if isinstance(value, str):
        lines = value.splitlines()
    elif isinstance(value, list):
        lines = value
    else:
        return None

    normalized = []

    for line in lines:
        if not isinstance(line, str):
            return None

        command = " ".join(line.strip().split())

        if not command:
            continue

        if command.startswith("$ ") or command.startswith("> "):
            command = command[2:].strip()

        normalized.append(command)

    return normalized


def get_expected_commands(correct_answer):
    if isinstance(correct_answer, dict):
        commands = correct_answer.get("commands")
    else:
        commands = correct_answer

    return normalize_commands(commands)


def get_attempt_for_request(request, task, attempt_id, *, lock=False):
    """
    Возвращает попытку обучающегося и проверяет её принадлежность заданию.

    Для преподавателя и администратора лимит времени не применяется.
    """
    if request.user.role in ("teacher", "admin"):
        return None, None

    if not attempt_id:
        return None, Response(
            {
                "detail": (
                    "Не найдена попытка выполнения. "
                    "Откройте задание заново."
                )
            },
            status=400,
        )

    try:
        attempts = TaskAttempt.objects

        if lock:
            attempts = attempts.select_for_update()

        attempt = attempts.get(
            id=attempt_id,
            task=task,
            user=request.user,
        )
    except (TaskAttempt.DoesNotExist, TypeError, ValueError):
        return None, Response(
            {
                "detail": (
                    "Попытка выполнения не найдена. "
                    "Откройте задание заново."
                )
            },
            status=404,
        )

    if attempt.completed_at is not None:
        return None, Response(
            {"detail": "Эта попытка уже завершена."},
            status=400,
        )

    elapsed_seconds = (
        timezone.now() - attempt.started_at
    ).total_seconds()
    time_limit_seconds = task.time_limit_minutes * 60

    if time_limit_seconds > 0 and elapsed_seconds > time_limit_seconds:
        attempt.completed_at = timezone.now()
        attempt.save(update_fields=["completed_at"])

        return None, Response(
            {
                "detail": (
                    "Время выполнения задания истекло. "
                    "Ответ не принят."
                )
            },
            status=403,
        )

    return attempt, None


class TaskScreenshotUploadView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, task_id):
        task = get_student_task_or_404(request, task_id)

        if is_task_closed_for_student(request.user, task):
            return Response(
                {"detail": "Срок сдачи задания истёк. Загрузка закрыта."},
                status=403,
            )

        if task.type != "cli":
            return Response(
                {
                    "detail": (
                        "Скриншот можно приложить только "
                        "к заданию типа CLI."
                    )
                },
                status=400,
            )

        _attempt, attempt_error = get_attempt_for_request(
            request,
            task,
            request.data.get("attempt_id"),
        )
        if attempt_error is not None:
            return attempt_error

        image_file = request.FILES.get("image")

        if image_file is None:
            return Response(
                {"detail": "Выберите изображение для загрузки."},
                status=400,
            )

        if image_file.size > MAX_SCREENSHOT_SIZE:
            return Response(
                {"detail": "Размер скриншота не должен превышать 5 МБ."},
                status=400,
            )

        try:
            image = Image.open(image_file)
            image.verify()
            image_format = image.format
        except (UnidentifiedImageError, OSError):
            return Response(
                {"detail": "Загруженный файл не является изображением."},
                status=400,
            )

        extension = ALLOWED_SCREENSHOT_FORMATS.get(image_format)

        if extension is None:
            return Response(
                {
                    "detail": (
                        "Поддерживаются только изображения PNG, "
                        "JPG и WEBP."
                    )
                },
                status=400,
            )

        image_file.seek(0)

        saved_path = default_storage.save(
            (
                f"task_screenshots/{request.user.id}/"
                f"{uuid4().hex}{extension}"
            ),
            ContentFile(image_file.read()),
        )

        return Response(
            {
                "path": saved_path,
                "url": request.build_absolute_uri(
                    default_storage.url(saved_path)
                ),
            },
            status=201,
        )


class TaskCliSubmitView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, task_id):
        task = get_student_task_or_404(request, task_id)

        if is_task_closed_for_student(request.user, task):
            return Response(
                {"detail": "Срок сдачи задания истёк. Отправка закрыта."},
                status=403,
            )

        if task.type != "cli":
            return Response(
                {"detail": "Это не задание типа CLI."},
                status=400,
            )

        answer = request.data.get("answer", {})

        if not isinstance(answer, dict):
            return Response(
                {"detail": "Ответ должен быть объектом."},
                status=400,
            )

        submitted_commands = normalize_commands(
            answer.get("commands", "")
        )
        expected_commands = get_expected_commands(task.correct_answer)

        if submitted_commands is None or not submitted_commands:
            return Response(
                {"detail": "Введите CLI-команды по одной на строку."},
                status=400,
            )

        if expected_commands is None or not expected_commands:
            return Response(
                {
                    "detail": (
                        "Для этого CLI-задания не задан эталон. "
                        "Попросите преподавателя указать команды "
                        "в поле эталонного ответа."
                    )
                },
                status=400,
            )

        screenshot_path = answer.get("screenshot_path")

        if screenshot_path:
            expected_prefix = f"task_screenshots/{request.user.id}/"

            if (
                not isinstance(screenshot_path, str)
                or not screenshot_path.startswith(expected_prefix)
                or not default_storage.exists(screenshot_path)
            ):
                return Response(
                    {
                        "detail": (
                            "Прикреплённый скриншот не найден. "
                            "Загрузите его ещё раз."
                        )
                    },
                    status=400,
                )

        try:
            with transaction.atomic():
                attempt, attempt_error = get_attempt_for_request(
                    request,
                    task,
                    request.data.get("attempt_id"),
                    lock=True,
                )

                if attempt_error is not None:
                    return attempt_error

                is_correct = submitted_commands == expected_commands
                errors = (
                    []
                    if is_correct
                    else [
                        "Команды не совпадают с эталонной последовательностью. "
                        "Проверьте названия команд, параметры и их порядок."
                    ]
                )

                Result.objects.create(
                    user=request.user,
                    task=task,
                    user_answer={
                        "commands": answer.get("commands", ""),
                        "screenshot_path": screenshot_path or "",
                    },
                    is_correct=is_correct,
                    score=task.points if is_correct else 0,
                )

                if attempt is not None:
                    attempt.completed_at = timezone.now()
                    attempt.save(update_fields=["completed_at"])

        except TaskAttempt.DoesNotExist:
            return Response(
                {
                    "detail": (
                        "Попытка выполнения не найдена. "
                        "Откройте задание заново."
                    )
                },
                status=404,
            )

        response_data = {
            "is_correct": is_correct,
            "errors": errors,
            "explanation": task.explanation,
            "recommendation": task.recommendation,
        }

        if screenshot_path:
            response_data["screenshot_url"] = request.build_absolute_uri(
                default_storage.url(screenshot_path)
            )

        return Response(response_data)
