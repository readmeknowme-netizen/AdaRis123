import random

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import (
    ActivityLog,
    FinalExamAttempt,
    SystemSettings,
    Task,
)


EXAM_QUESTION_COUNT = 20


def log_exam_activity(request, action, description):
    ActivityLog.objects.create(
        user=request.user,
        action=action,
        description=description,
        ip_address=request.META.get("REMOTE_ADDR") or None,
    )


def select_exam_questions():
    now = timezone.now()

    tasks = list(
        Task.objects
        .filter(
            type="test",
            topic__is_available=True,
        )
        .filter(
            Q(topic__opens_at__isnull=True)
            | Q(topic__opens_at__lte=now)
        )
        .select_related("topic", "topic__module")
        .order_by(
            "topic__module__order",
            "topic__order",
            "id",
        )
    )

    topics = {}
    topic_ids = []

    for task in tasks:
        if task.topic_id not in topics:
            topics[task.topic_id] = []
            topic_ids.append(task.topic_id)

        topics[task.topic_id].append(task)

    if not topic_ids:
        return []

    for topic_tasks in topics.values():
        random.shuffle(topic_tasks)

    random.shuffle(topic_ids)

    selected = []

    # По возможности берём вопросы из разных тем по очереди.
    while len(selected) < EXAM_QUESTION_COUNT:
        added_in_round = False

        for topic_id in topic_ids:
            if topics[topic_id]:
                selected.append(topics[topic_id].pop())
                added_in_round = True

                if len(selected) >= EXAM_QUESTION_COUNT:
                    break

        if not added_in_round:
            break

    return selected


class FinalExamStartView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        if request.user.role != "student":
            return Response(
                {"detail": "Итоговый экзамен доступен только студентам."},
                status=403,
            )

        selected_tasks = select_exam_questions()

        if not selected_tasks:
            return Response(
                {
                    "detail": (
                        "Нет доступных тестовых заданий для экзамена. "
                        "Сначала добавьте вопросы в доступные темы курса."
                    )
                },
                status=400,
            )

        settings_object = SystemSettings.load()
        time_limit = min(
            60,
            settings_object.max_time_limit_minutes,
        )
        if time_limit <= 0:
            time_limit = 60

        attempt = FinalExamAttempt.objects.create(
            user=request.user,
            question_ids=[task.id for task in selected_tasks],
            time_limit_minutes=time_limit,
            pass_percent=settings_object.default_pass_percent,
        )

        log_exam_activity(
            request,
            "create",
            (
                f"Пользователь «{request.user.username}» начал итоговый "
                f"экзамен, попытка #{attempt.id}."
            ),
        )

        return Response({
            "attempt_id": attempt.id,
            "title": "Итоговый экзамен",
            "question_count": len(selected_tasks),
            "time_limit_minutes": attempt.time_limit_minutes,
            "pass_percent": attempt.pass_percent,
            "started_at": attempt.started_at,
            "questions": [
                {
                    "id": task.id,
                    "question_text": task.question_text,
                    "points": task.points,
                }
                for task in selected_tasks
            ],
        })


class FinalExamTabEventView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        if request.user.role != "student":
            return Response(
                {"detail": "Событие доступно только студентам."},
                status=403,
            )

        if request.data.get("event") != "tab_hidden":
            return Response(
                {"detail": "Неизвестный тип события."},
                status=400,
            )

        attempt_id = request.data.get("attempt_id")

        try:
            with transaction.atomic():
                attempt = (
                    FinalExamAttempt.objects
                    .select_for_update()
                    .get(
                        id=attempt_id,
                        user=request.user,
                        completed_at__isnull=True,
                    )
                )
                attempt.tab_switch_count += 1
                attempt.save(update_fields=["tab_switch_count"])

        except (
            FinalExamAttempt.DoesNotExist,
            TypeError,
            ValueError,
        ):
            return Response(
                {"detail": "Активная попытка экзамена не найдена."},
                status=404,
            )

        return Response({
            "recorded": True,
            "tab_switch_count": attempt.tab_switch_count,
        })


class FinalExamSubmitView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        if request.user.role != "student":
            return Response(
                {"detail": "Итоговый экзамен доступен только студентам."},
                status=403,
            )

        attempt_id = request.data.get("attempt_id")
        answers = request.data.get("answers")

        if not isinstance(answers, dict):
            return Response(
                {"detail": "Ответы должны быть переданы в виде объекта."},
                status=400,
            )

        try:
            with transaction.atomic():
                attempt = (
                    FinalExamAttempt.objects
                    .select_for_update()
                    .get(
                        id=attempt_id,
                        user=request.user,
                    )
                )

                if attempt.completed_at is not None:
                    return Response(
                        {"detail": "Эта попытка уже завершена."},
                        status=400,
                    )

                elapsed = (
                    timezone.now() - attempt.started_at
                ).total_seconds()
                time_expired = (
                    elapsed > attempt.time_limit_minutes * 60
                )

                tasks = list(
                    Task.objects.filter(
                        id__in=attempt.question_ids,
                        type="test",
                    )
                )
                tasks_by_id = {task.id: task for task in tasks}

                total_points = 0
                earned_points = 0
                question_results = []

                if not time_expired:
                    for task_id in attempt.question_ids:
                        task = tasks_by_id.get(task_id)
                        if task is None:
                            continue

                        points = max(task.points, 0)
                        total_points += points

                        submitted_answer = answers.get(str(task_id), {})
                        if not isinstance(submitted_answer, dict):
                            submitted_answer = {}

                        correct_answer = task.correct_answer
                        expected_value = (
                            correct_answer.get("correct")
                            if isinstance(correct_answer, dict)
                            else correct_answer
                        )

                        is_correct = (
                            str(
                                submitted_answer.get("value", "")
                            ).strip().casefold()
                            == str(expected_value).strip().casefold()
                        )

                        if is_correct:
                            earned_points += points

                        question_results.append({
                            "task_id": task.id,
                            "is_correct": is_correct,
                            "points": points if is_correct else 0,
                            "explanation": task.explanation,
                            "recommendation": task.recommendation,
                        })

                score_percent = (
                    round(earned_points / total_points * 100)
                    if total_points and not time_expired
                    else 0
                )

                attempt.answers = answers
                attempt.completed_at = timezone.now()
                attempt.score_percent = score_percent
                attempt.passed = (
                    not time_expired
                    and score_percent >= attempt.pass_percent
                )
                attempt.save(
                    update_fields=[
                        "answers",
                        "completed_at",
                        "score_percent",
                        "passed",
                    ]
                )

        except (
            FinalExamAttempt.DoesNotExist,
            TypeError,
            ValueError,
        ):
            return Response(
                {"detail": "Попытка экзамена не найдена."},
                status=404,
            )

        log_exam_activity(
            request,
            "submit",
            (
                f"Пользователь «{request.user.username}» завершил "
                f"итоговый экзамен, попытка #{attempt.id}; результат "
                f"{score_percent}%; событий скрытия вкладки: "
                f"{attempt.tab_switch_count}."
            ),
        )

        return Response({
            "score_percent": score_percent,
            "pass_percent": attempt.pass_percent,
            "passed": attempt.passed,
            "earned_points": earned_points,
            "total_points": total_points,
            "tab_switch_count": attempt.tab_switch_count,
            "time_expired": time_expired,
            "questions": question_results,
        })
