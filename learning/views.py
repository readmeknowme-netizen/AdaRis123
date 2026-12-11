import ipaddress
import json

from django.core.files.storage import default_storage
from django.db import transaction
from django.db.models import Avg, Count, Max, Q, Sum
from django.http import JsonResponse
from django.shortcuts import render
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt

from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.permissions import (
    AllowAny,
    BasePermission,
    IsAuthenticated,
)
from rest_framework.response import Response
from rest_framework.views import APIView

from .deadlines import get_task_deadline_data, is_task_closed_for_student
from .models import (
    ActivityLog,
    GlossaryTerm,
    Module,
    Quiz,
    QuizAttempt,
    Result,
    Task,
    TaskAttempt,
    Topic,
)
from .scheme_validation import check_scheme_answer
from .serializers import (
    GlossaryTermSerializer,
    ModuleSerializer,
    QuizSerializer,
    TaskSerializer,
    TopicSerializer,
)
from .subnet import check_subnet


UNLOCK_THRESHOLD = 70


def log_activity(request, action, description):
    ActivityLog.objects.create(
        user=request.user if request.user.is_authenticated else None,
        action=action,
        description=description,
        ip_address=request.META.get("REMOTE_ADDR") or None,
    )


class ActivityLogModelViewSetMixin:
    def perform_create(self, serializer):
        super().perform_create(serializer)
        obj = serializer.instance

        log_activity(
            self.request,
            "create",
            (
                f"Создан объект «{obj}» "
                f"(раздел: {obj._meta.verbose_name})."
            ),
        )

    def perform_update(self, serializer):
        obj = serializer.instance
        object_description = str(obj)
        model_name = obj._meta.verbose_name

        super().perform_update(serializer)

        log_activity(
            self.request,
            "update",
            (
                f"Изменён объект «{object_description}» "
                f"(раздел: {model_name})."
            ),
        )

    def perform_destroy(self, instance):
        object_description = str(instance)
        model_name = instance._meta.verbose_name

        super().perform_destroy(instance)

        log_activity(
            self.request,
            "delete",
            (
                f"Удалён объект «{object_description}» "
                f"(раздел: {model_name})."
            ),
        )


def is_teacher_or_admin(request):
    return (
        request.user.is_authenticated
        and request.user.role in ("teacher", "admin")
    )


def get_mcq_data(task):
    """
    Проверяет JSON тестового задания.

    Ожидаемый формат:
    {
        "options": [
            {"id": "a", "text": "Вариант А"},
            {"id": "b", "text": "Вариант Б"}
        ],
        "correct": "b"
    }
    """
    answer_data = task.correct_answer

    if not isinstance(answer_data, dict):
        return None

    options = answer_data.get("options")
    correct_id = answer_data.get("correct")

    if not isinstance(options, list) or len(options) < 2:
        return None

    if not isinstance(correct_id, str):
        return None

    option_ids = set()

    for option in options:
        if (
            not isinstance(option, dict)
            or not isinstance(option.get("id"), str)
            or not isinstance(option.get("text"), str)
            or not option["id"].strip()
            or not option["text"].strip()
        ):
            return None

        option_ids.add(option["id"])

    if len(option_ids) != len(options) or correct_id not in option_ids:
        return None

    return {
        "options": options,
        "correct_id": correct_id,
    }


def build_course_progress(user_id, include_closed=False):
    """
    Строит прогресс по темам на основе обычных заданий и тестов.

    Обычное задание считается за одну единицу прогресса.
    Тестовые вопросы учитываются по фактическому количеству заданий
    типа «Тест» в теме, а не по Quiz.question_count.
    Для каждой темы учитывается лучший завершённый результат теста.
    """
    topics = (
        Topic.objects
        .select_related("module")
        .order_by("module__order", "module__id", "order", "id")
    )

    if not include_closed:
        topics = topics.filter(is_available=True)

    topic_list = list(topics)

    if not topic_list:
        return []

    topic_ids = [topic.id for topic in topic_list]

    task_totals = (
        Task.objects
        .filter(topic_id__in=topic_ids)
        .exclude(type="test")
        .values("topic_id")
        .annotate(total=Count("id"))
    )
    task_total_map = {
        row["topic_id"]: row["total"]
        for row in task_totals
    }

    correct_task_totals = (
        Result.objects
        .filter(
            user_id=user_id,
            is_correct=True,
            task__topic_id__in=topic_ids,
        )
        .exclude(task__type="test")
        .values("task__topic_id")
        .annotate(done=Count("task_id", distinct=True))
    )
    task_done_map = {
        row["task__topic_id"]: row["done"]
        for row in correct_task_totals
    }

    test_task_totals = (
        Task.objects
        .filter(
            topic_id__in=topic_ids,
            type="test",
        )
        .values("topic_id")
        .annotate(total=Count("id"))
    )
    test_task_total_map = {
        row["topic_id"]: row["total"]
        for row in test_task_totals
    }

    quiz_topic_by_id = dict(
        Quiz.objects
        .filter(topic_id__in=topic_ids)
        .values_list("id", "topic_id")
    )

    best_quiz_scores = (
        QuizAttempt.objects
        .filter(
            user_id=user_id,
            completed_at__isnull=False,
            quiz__topic_id__in=topic_ids,
        )
        .values("quiz_id")
        .annotate(best_score=Max("score_percent"))
    )

    best_score_by_topic_id = {}

    for row in best_quiz_scores:
        topic_id = quiz_topic_by_id.get(row["quiz_id"])

        if topic_id is None:
            continue

        score = max(0, min(float(row["best_score"] or 0), 100))
        best_score_by_topic_id[topic_id] = max(
            best_score_by_topic_id.get(topic_id, 0),
            score,
        )

    result = []
    previous_topic_blocks_next = False

    for topic in topic_list:
        task_total = task_total_map.get(topic.id, 0)
        task_done = min(task_done_map.get(topic.id, 0), task_total)

        test_total = test_task_total_map.get(topic.id, 0)
        best_test_score = best_score_by_topic_id.get(topic.id, 0)
        test_credit = test_total * best_test_score / 100

        total = task_total + test_total
        completed_credit = task_done + test_credit

        if total > 0:
            progress = round(completed_credit / total * 100)
            done = min(round(completed_credit), total)
            has_assessment = True
        else:
            progress = 0
            done = 0
            has_assessment = False

        result.append({
            "topic": topic,
            "total": total,
            "done": done,
            "progress": progress,
            "locked": previous_topic_blocks_next,
        })

        if has_assessment:
            previous_topic_blocks_next = progress < UNLOCK_THRESHOLD

    return result


def get_module_progress(user_id):
    """
    Собирает прогресс по модулям.

    Тема учитывается при разблокировке следующего модуля, если она доступна,
    уже открыта по расписанию и в ней есть задания или тестовые вопросы.
    """
    progress_items = build_course_progress(
        user_id,
        include_closed=True,
    )
    progress_by_topic_id = {
        item["topic"].id: item
        for item in progress_items
    }

    modules = Module.objects.all().order_by("order", "id")
    result = []
    previous_module_complete = True
    now = timezone.now()

    for module in modules:
        topics = list(
            Topic.objects
            .filter(module=module)
            .order_by("order", "id")
        )

        topic_data = []
        assessed_progress = []

        for topic in topics:
            item = progress_by_topic_id.get(topic.id)

            if item is not None:
                total = item["total"]
                done = item["done"]
                progress = item["progress"]
            else:
                ordinary_task_count = (
                    Task.objects
                    .filter(topic=topic)
                    .exclude(type="test")
                    .count()
                )
                test_task_count = Task.objects.filter(
                    topic=topic,
                    type="test",
                ).count()

                total = ordinary_task_count + test_task_count
                done = 0
                progress = 0

            is_scheduled_open = (
                topic.opens_at is None or topic.opens_at <= now
            )

            counts_toward_completion = (
                topic.is_available
                and is_scheduled_open
                and total > 0
            )

            if counts_toward_completion:
                assessed_progress.append(progress)

            topic_data.append({
                "topic_id": topic.id,
                "title": topic.title,
                "is_available": topic.is_available,
                "is_locked": (
                    not topic.is_available
                    or not is_scheduled_open
                    or not previous_module_complete
                ),
                "lock_threshold": UNLOCK_THRESHOLD,
                "total": total,
                "done": done,
                "progress": progress,
                "opens_at": (
                    topic.opens_at.isoformat()
                    if topic.opens_at else None
                ),
                "deadline_at": (
                    topic.deadline_at.isoformat()
                    if topic.deadline_at else None
                ),
                "is_overdue": bool(
                    topic.deadline_at
                    and topic.deadline_at < now
                    and progress < UNLOCK_THRESHOLD
                ),
            })

        module_complete = all(
            progress >= UNLOCK_THRESHOLD
            for progress in assessed_progress
        )

        module_progress = (
            round(sum(assessed_progress) / len(assessed_progress))
            if assessed_progress
            else 100
        )

        result.append({
            "id": module.id,
            "title": module.title,
            "order": module.order,
            "description": module.description,
            "is_locked": not previous_module_complete,
            "is_completed": module_complete,
            "progress": module_progress,
            "topics": topic_data,
        })

        previous_module_complete = module_complete

    return result


def get_locked_module_ids(user):
    if (
        not user.is_authenticated
        or user.role in ("teacher", "admin")
    ):
        return set()

    return {
        module["id"]
        for module in get_module_progress(user.id)
        if module["is_locked"]
    }


def get_locked_topic_ids(user):
    if (
        not user.is_authenticated
        or user.role in ("teacher", "admin")
    ):
        return set()

    locked_module_ids = get_locked_module_ids(user)
    now = timezone.now()

    topics = Topic.objects.all()
    locked_ids = set()

    for topic in topics:
        if (
            topic.module_id in locked_module_ids
            or not topic.is_available
            or (topic.opens_at is not None and topic.opens_at > now)
        ):
            locked_ids.add(topic.id)

    return locked_ids


class IsTeacherOrAdmin(BasePermission):
    message = (
        "Изменять учебный контент могут только преподаватель "
        "или администратор."
    )

    def has_permission(self, request, view):
        return is_teacher_or_admin(request)


class IsNotTeacher(BasePermission):
    message = (
        "Преподаватель может просматривать тесты и задания, "
        "но не может проходить их."
    )

    def has_permission(self, request, view):
        return (
            request.user.is_authenticated
            and request.user.role != "teacher"
        )


class ModuleViewSet(ActivityLogModelViewSetMixin, viewsets.ModelViewSet):
    queryset = Module.objects.all().order_by("order", "id")
    serializer_class = ModuleSerializer

    def get_permissions(self):
        if self.action in ("list", "retrieve"):
            return [AllowAny()]

        return [IsAuthenticated(), IsTeacherOrAdmin()]


class TopicViewSet(ActivityLogModelViewSetMixin, viewsets.ModelViewSet):
    queryset = (
        Topic.objects
        .select_related("module")
        .all()
        .order_by("order", "id")
    )
    serializer_class = TopicSerializer

    def get_queryset(self):
        queryset = super().get_queryset()
        module_id = self.request.query_params.get("module")

        if module_id:
            queryset = queryset.filter(module_id=module_id)

        if not is_teacher_or_admin(self.request):
            if not self.request.user.is_authenticated:
                return queryset.none()

            locked_ids = get_locked_topic_ids(self.request.user)
            queryset = queryset.filter(is_available=True)

            if locked_ids:
                queryset = queryset.exclude(id__in=locked_ids)

        return queryset

    def get_permissions(self):
        if self.action in ("list", "retrieve"):
            return [IsAuthenticated()]

        return [IsAuthenticated(), IsTeacherOrAdmin()]


class TaskViewSet(ActivityLogModelViewSetMixin, viewsets.ModelViewSet):
    queryset = (
        Task.objects
        .select_related("topic", "topic__module")
        .all()
        .order_by("id")
    )
    serializer_class = TaskSerializer

    def get_queryset(self):
        queryset = super().get_queryset()
        topic_id = self.request.query_params.get("topic")

        if topic_id:
            queryset = queryset.filter(topic_id=topic_id)

        if not is_teacher_or_admin(self.request):
            if not self.request.user.is_authenticated:
                return queryset.none()

            locked_ids = get_locked_topic_ids(self.request.user)
            queryset = queryset.filter(topic__is_available=True)

            if locked_ids:
                queryset = queryset.exclude(topic_id__in=locked_ids)

        return queryset

    def get_permissions(self):
        if self.action in ("list", "retrieve"):
            return [IsAuthenticated()]

        if self.action in ("start", "submit"):
            return [IsAuthenticated(), IsNotTeacher()]

        return [IsAuthenticated(), IsTeacherOrAdmin()]

    def retrieve(self, request, *args, **kwargs):
        task = self.get_object()
        data = dict(self.get_serializer(task).data)
        data.update(get_task_deadline_data(request.user, task))
        return Response(data)

    @action(detail=True, methods=["post"])
    def start(self, request, pk=None):
        """Начинает отдельную попытку выполнения задания."""
        task = self.get_object()

        if task.type == "test":
            return Response(
                {
                    "detail": (
                        "Тестовые вопросы запускаются "
                        "через раздел тестов темы."
                    )
                },
                status=400,
            )

        if is_task_closed_for_student(request.user, task):
            return Response(
                {"detail": "Срок сдачи задания истёк. Отправка закрыта."},
                status=403,
            )

        attempt = TaskAttempt.objects.create(
            user=request.user,
            task=task,
        )

        return Response({
            "attempt_id": attempt.id,
            "started_at": attempt.started_at,
            "time_limit_minutes": task.time_limit_minutes,
        })

    @action(detail=True, methods=["post"])
    def submit(self, request, pk=None):
        task = self.get_object()

        if is_task_closed_for_student(request.user, task):
            return Response(
                {"detail": "Срок сдачи задания истёк. Отправка закрыта."},
                status=403,
            )

        if task.type == "cli":
            return Response(
                {
                    "detail": (
                        "CLI-задания отправляются через "
                        "специальную форму CLI."
                    )
                },
                status=400,
            )

        if task.type == "test":
            return Response(
                {
                    "detail": (
                        "Тестовые вопросы отправляются "
                        "через раздел тестов темы."
                    )
                },
                status=400,
            )

        answer = request.data.get("answer", {})
        attempt_id = request.data.get("attempt_id")

        if not isinstance(answer, dict):
            return Response(
                {
                    "is_correct": False,
                    "expected": None,
                    "errors": ["Ответ должен быть передан в виде объекта."],
                    "explanation": task.explanation,
                    "recommendation": task.recommendation,
                },
                status=400,
            )

        try:
            with transaction.atomic():
                attempt = (
                    TaskAttempt.objects
                    .select_for_update()
                    .get(
                        id=attempt_id,
                        task=task,
                        user=request.user,
                    )
                )

                if attempt.completed_at is not None:
                    return Response(
                        {"detail": "Эта попытка уже завершена."},
                        status=400,
                    )

                elapsed_seconds = (
                    timezone.now() - attempt.started_at
                ).total_seconds()
                time_limit_seconds = task.time_limit_minutes * 60

                if (
                    time_limit_seconds > 0
                    and elapsed_seconds > time_limit_seconds
                ):
                    attempt.completed_at = timezone.now()
                    attempt.save(update_fields=["completed_at"])
                    return Response(
                        {
                            "detail": (
                                "Время выполнения задания истекло. "
                                "Ответ не принят."
                            )
                        },
                        status=403,
                    )

                if task.type == "subnet":
                    try:
                        verdict = check_subnet(
                            user_ip=answer.get("ip", ""),
                            user_mask=int(answer.get("mask", 0)),
                            user_net=answer.get("network", ""),
                            user_bcast=answer.get("broadcast", ""),
                            correct_ip=task.ip_address,
                            correct_mask=task.mask_prefix or 24,
                            user_hosts=answer.get("hosts"),
                        )
                    except (TypeError, ValueError):
                        verdict = {
                            "is_correct": False,
                            "expected": None,
                            "errors": [
                                "Проверьте введённые числовые значения."
                            ],
                        }

                elif task.type == "text":
                    submitted_value = answer.get("value", "")
                    expected_value = getattr(
                        task,
                        "expected_text_answer",
                        "",
                    )

                    if not expected_value:
                        legacy_value = task.correct_answer

                        if isinstance(legacy_value, dict):
                            expected_value = legacy_value.get("value", "")
                        elif isinstance(legacy_value, str):
                            expected_value = legacy_value
                        else:
                            expected_value = ""

                    if (
                        isinstance(submitted_value, str)
                        and isinstance(expected_value, str)
                    ):
                        normalized_submitted = " ".join(
                            submitted_value.split()
                        ).casefold()
                        normalized_expected = " ".join(
                            expected_value.split()
                        ).casefold()
                        is_correct = (
                            bool(normalized_expected)
                            and normalized_submitted == normalized_expected
                        )
                    else:
                        is_correct = False

                    verdict = {
                        "is_correct": is_correct,
                        "expected": None,
                        "errors": (
                            []
                            if is_correct
                            else ["Ответ неверный."]
                        ),
                    }

                elif task.type == "calc":
                    submitted_value = answer.get("value", "")
                    expected_value = getattr(
                        task,
                        "expected_text_answer",
                        "",
                    )

                    if not expected_value:
                        legacy_value = task.correct_answer

                        if isinstance(legacy_value, dict):
                            expected_value = legacy_value.get("value", "")
                        elif isinstance(legacy_value, str):
                            expected_value = legacy_value
                        else:
                            expected_value = ""

                    is_correct = bool(
                        isinstance(submitted_value, str)
                        and isinstance(expected_value, str)
                        and submitted_value.strip().casefold()
                        == expected_value.strip().casefold()
                    )

                    verdict = {
                        "is_correct": is_correct,
                        "expected": None,
                        "errors": (
                            []
                            if is_correct
                            else ["Ответ неверный."]
                        ),
                    }

                elif task.type == "scheme":
                    try:
                        is_correct, errors = check_scheme_answer(
                            task,
                            answer,
                        )
                    except ValueError as error:
                        return Response(
                            {"detail": str(error)},
                            status=400,
                        )

                    verdict = {
                        "is_correct": is_correct,
                        "expected": None,
                        "errors": errors,
                    }

                else:
                    verdict = {
                        "is_correct": False,
                        "expected": None,
                        "errors": [
                            "Этот тип задания не поддерживает "
                            "отправку через эту форму."
                        ],
                    }

                verdict["explanation"] = task.explanation
                verdict["recommendation"] = task.recommendation

                Result.objects.create(
                    user=request.user,
                    task=task,
                    user_answer=answer,
                    is_correct=verdict["is_correct"],
                    score=task.points if verdict["is_correct"] else 0,
                )

                attempt.completed_at = timezone.now()
                attempt.save(update_fields=["completed_at"])

                log_activity(
                    request,
                    "submit",
                    (
                        f"Пользователь «{request.user.username}» отправил "
                        f"ответ на задание #{task.id}; результат: "
                        f"{'верно' if verdict['is_correct'] else 'неверно'}."
                    ),
                )

                return Response(verdict)

        except TaskAttempt.DoesNotExist:
            return Response(
                {
                    "detail": (
                        "Активная попытка не найдена. "
                        "Начните выполнение задания заново."
                    )
                },
                status=404,
            )
        except (TypeError, ValueError):
            return Response(
                {"detail": "Не указана корректная попытка задания."},
                status=400,
            )


class QuizViewSet(ActivityLogModelViewSetMixin, viewsets.ModelViewSet):
    serializer_class = QuizSerializer
    queryset = Quiz.objects.select_related("topic", "topic__module").all()

    def get_queryset(self):
        queryset = super().get_queryset()

        if not is_teacher_or_admin(self.request):
            if not self.request.user.is_authenticated:
                return queryset.none()

            locked_ids = get_locked_topic_ids(self.request.user)
            queryset = queryset.filter(topic__is_available=True)

            if locked_ids:
                queryset = queryset.exclude(topic_id__in=locked_ids)

        return queryset.order_by("id")

    def get_permissions(self):
        if self.action in ("list", "retrieve"):
            return [IsAuthenticated()]

        if self.action in ("start", "submit"):
            return [IsAuthenticated(), IsNotTeacher()]

        return [IsAuthenticated(), IsTeacherOrAdmin()]

    @action(detail=True, methods=["post"])
    def start(self, request, pk=None):
        """
        Запускает одну общую попытку по всем тестовым вопросам темы.
        quiz.question_count и quiz.task_id здесь не ограничивают список:
        берутся все задания type="test", связанные с темой Quiz.
        """
        quiz = self.get_object()

        topic_tasks = list(
            Task.objects
            .filter(
                topic=quiz.topic,
                type="test",
            )
            .order_by("id")
        )

        if not topic_tasks:
            return Response(
                {"detail": "В этой теме нет заданий типа «Тест»."},
                status=400,
            )

        selected = []

        for task in topic_tasks:
            mcq_data = get_mcq_data(task)

            if not mcq_data:
                return Response(
                    {
                        "detail": (
                            f"Вопрос #{task.id} оформлен некорректно. "
                            "Для него нужны минимум два варианта ответа "
                            "и один правильный вариант."
                        )
                    },
                    status=400,
                )

            selected.append((task, mcq_data))

        question_ids = [task.id for task, _ in selected]

        attempt = QuizAttempt.objects.create(
            user=request.user,
            quiz=quiz,
            question_ids=question_ids,
        )

        log_activity(
            request,
            "create",
            (
                f"Пользователь «{request.user.username}» начал "
                f"общую попытку теста «{quiz.title}» по теме "
                f"«{quiz.topic.title}»: {len(selected)} вопросов, "
                f"попытка #{attempt.id}."
            ),
        )

        questions = [
            {
                "id": task.id,
                "question_text": task.question_text,
                "points": task.points,
                "options": mcq_data["options"],
            }
            for task, mcq_data in selected
        ]

        return Response({
            "attempt_id": attempt.id,
            "quiz_title": quiz.title,
            "time_limit_minutes": quiz.time_limit_minutes,
            "pass_percent": quiz.pass_percent,
            "started_at": attempt.started_at,
            "questions": questions,
        })

    @action(detail=True, methods=["post"])
    def submit(self, request, pk=None):
        quiz = self.get_object()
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
                    QuizAttempt.objects
                    .select_for_update()
                    .get(
                        id=attempt_id,
                        quiz=quiz,
                        user=request.user,
                    )
                )

                if attempt.completed_at is not None:
                    return Response(
                        {"detail": "Эта попытка уже завершена."},
                        status=400,
                    )

                elapsed_seconds = (
                    timezone.now() - attempt.started_at
                ).total_seconds()
                time_limit_seconds = quiz.time_limit_minutes * 60

                if (
                    time_limit_seconds > 0
                    and elapsed_seconds > time_limit_seconds
                ):
                    attempt.answers = answers
                    attempt.completed_at = timezone.now()
                    attempt.score_percent = 0
                    attempt.passed = False
                    attempt.save(
                        update_fields=[
                            "answers",
                            "completed_at",
                            "score_percent",
                            "passed",
                        ]
                    )

                    log_activity(
                        request,
                        "submit",
                        (
                            f"Пользователь «{request.user.username}» "
                            f"завершил попытку теста «{quiz.title}» "
                            f"(попытка #{attempt.id}): время истекло, "
                            "результат 0%."
                        ),
                    )

                    return Response(
                        {
                            "detail": (
                                "Время теста истекло. "
                                "Попытка не засчитана."
                            ),
                            "score_percent": 0,
                            "pass_percent": quiz.pass_percent,
                            "passed": False,
                            "earned_points": 0,
                            "total_points": 0,
                            "questions": [],
                        },
                        status=400,
                    )

                question_ids = attempt.question_ids or []

                tasks = list(
                    Task.objects.filter(
                        id__in=question_ids,
                        topic=quiz.topic,
                        type="test",
                    )
                )
                tasks_by_id = {task.id: task for task in tasks}

                # Сохраняем порядок вопросов, записанный при старте попытки.
                ordered_tasks = [
                    tasks_by_id[task_id]
                    for task_id in question_ids
                    if task_id in tasks_by_id
                ]

                if len(ordered_tasks) != len(question_ids):
                    return Response(
                        {
                            "detail": (
                                "Не все вопросы этой попытки найдены. "
                                "Результат не сохранён."
                            )
                        },
                        status=400,
                    )

                total_points = sum(task.points for task in ordered_tasks)
                earned_points = 0
                question_results = []

                for task in ordered_tasks:
                    submitted_answer = answers.get(str(task.id), {})

                    if not isinstance(submitted_answer, dict):
                        submitted_answer = {}

                    mcq_data = get_mcq_data(task)
                    submitted_value = submitted_answer.get("value", "")

                    is_correct = bool(
                        mcq_data
                        and isinstance(submitted_value, str)
                        and submitted_value == mcq_data["correct_id"]
                    )

                    points_earned = task.points if is_correct else 0
                    earned_points += points_earned

                    question_results.append({
                        "task_id": task.id,
                        "is_correct": is_correct,
                        "points": points_earned,
                        "explanation": task.explanation,
                        "recommendation": task.recommendation,
                    })

                score_percent = (
                    round(earned_points / total_points * 100)
                    if total_points
                    else 0
                )
                passed = score_percent >= quiz.pass_percent

                attempt.answers = answers
                attempt.completed_at = timezone.now()
                attempt.score_percent = score_percent
                attempt.passed = passed
                attempt.save(
                    update_fields=[
                        "answers",
                        "completed_at",
                        "score_percent",
                        "passed",
                    ]
                )

                log_activity(
                    request,
                    "submit",
                    (
                        f"Пользователь «{request.user.username}» завершил "
                        f"попытку теста «{quiz.title}» "
                        f"(попытка #{attempt.id}): результат "
                        f"{score_percent}%, "
                        f"{'тест пройден' if passed else 'тест не пройден'}."
                    ),
                )

                return Response({
                    "score_percent": score_percent,
                    "pass_percent": quiz.pass_percent,
                    "passed": passed,
                    "earned_points": earned_points,
                    "total_points": total_points,
                    "questions": question_results,
                })

        except (QuizAttempt.DoesNotExist, TypeError, ValueError):
            return Response(
                {"detail": "Попытка теста не найдена."},
                status=404,
            )


class GlossaryViewSet(ActivityLogModelViewSetMixin, viewsets.ModelViewSet):
    serializer_class = GlossaryTermSerializer
    queryset = GlossaryTerm.objects.select_related("module").all()

    def get_queryset(self):
        queryset = super().get_queryset()
        search = self.request.query_params.get("search")
        module_id = self.request.query_params.get("module")

        if search:
            queryset = queryset.filter(
                Q(term__icontains=search)
                | Q(definition__icontains=search)
            )

        if module_id:
            queryset = queryset.filter(module_id=module_id)

        return queryset.order_by("term")

    def get_permissions(self):
        if self.action in ("list", "retrieve"):
            return [IsAuthenticated()]

        return [IsAuthenticated(), IsTeacherOrAdmin()]


@csrf_exempt
def check_subnet_api(request):
    if request.method != "POST":
        return JsonResponse(
            {"error": "Только POST-запросы."},
            status=405,
        )

    try:
        data = json.loads(request.body)
        ip = data.get("ip", "")
        mask = int(data.get("mask", 24))
        network = ipaddress.IPv4Network(
            f"{ip}/{mask}",
            strict=False,
        )

        return JsonResponse({
            "is_correct": True,
            "expected": {
                "network": str(network.network_address),
                "broadcast": str(network.broadcast_address),
                "hosts": max(network.num_addresses - 2, 0),
            },
            "errors": [],
        })

    except (ValueError, TypeError, json.JSONDecodeError) as error:
        return JsonResponse(
            {
                "is_correct": False,
                "expected": None,
                "errors": [f"Ошибка: {error}"],
            },
            status=400,
        )


def subnet_test_page(request):
    return render(request, "subnet_test.html")


class KnowledgeMapView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        data = get_module_progress(request.user.id)

        if is_teacher_or_admin(request):
            for module in data:
                module["is_locked"] = False

                for topic in module["topics"]:
                    topic["is_locked"] = False
                    topic["is_overdue"] = False

        return Response(data)


class CurrentUserView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response({
            "id": request.user.id,
            "username": request.user.username,
            "role": request.user.role,
        })


class TeacherResultsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if not is_teacher_or_admin(request):
            return Response(
                {
                    "detail": (
                        "Доступ разрешён только преподавателю "
                        "или администратору."
                    )
                },
                status=403,
            )

        results = (
            Result.objects
            .select_related("user", "task", "task__topic")
            .order_by("-created_at")
        )

        data = []

        for result in results:
            user_answer = (
                result.user_answer
                if isinstance(result.user_answer, dict)
                else {}
            )
            screenshot_path = user_answer.get("screenshot_path")
            screenshot_url = None

            if (
                isinstance(screenshot_path, str)
                and screenshot_path
                and default_storage.exists(screenshot_path)
            ):
                screenshot_url = request.build_absolute_uri(
                    default_storage.url(screenshot_path)
                )

            data.append({
                "id": result.id,
                "student": (
                    result.user.username if result.user else "Не указан"
                ),
                "task_id": result.task_id,
                "task": result.task.question_text,
                "topic_id": result.task.topic_id,
                "topic": result.task.topic.title,
                "is_correct": result.is_correct,
                "score": result.score,
                "created_at": result.created_at.isoformat(),
                "user_answer": user_answer,
                "screenshot_url": screenshot_url,
            })

        return Response(data)


class TeacherAnalyticsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if not is_teacher_or_admin(request):
            return Response(
                {
                    "detail": (
                        "Доступ разрешён только преподавателю "
                        "или администратору."
                    )
                },
                status=403,
            )

        results = Result.objects.all()

        summary = results.aggregate(
            attempts=Count("id"),
            errors=Count("id", filter=Q(is_correct=False)),
            average_score=Avg("score"),
        )

        topic_rows = (
            results
            .values("task__topic_id", "task__topic__title")
            .annotate(
                attempts=Count("id"),
                errors=Count("id", filter=Q(is_correct=False)),
                average_score=Avg("score"),
            )
            .order_by("-errors", "task__topic__title")
        )

        topics = [
            {
                "topic_id": row["task__topic_id"],
                "topic": row["task__topic__title"],
                "attempts": row["attempts"],
                "errors": row["errors"],
                "error_percent": (
                    round(row["errors"] / row["attempts"] * 100)
                    if row["attempts"]
                    else 0
                ),
                "average_score": (
                    round(row["average_score"], 2)
                    if row["average_score"] is not None
                    else 0
                ),
            }
            for row in topic_rows
        ]

        return Response({
            "attempts": summary["attempts"] or 0,
            "errors": summary["errors"] or 0,
            "average_score": (
                round(summary["average_score"], 2)
                if summary["average_score"] is not None
                else 0
            ),
            "topics": topics,
        })


class StudentStatsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        task_types = ["calc", "subnet", "cli", "scheme"]

        ordinary_tasks = (
            Task.objects
            .filter(topic__is_available=True)
            .filter(type__in=task_types)
        )

        results = (
            Result.objects
            .filter(
                user=request.user,
                task__type__in=task_types,
            )
            .select_related("task", "task__topic")
            .order_by("-created_at")
        )

        total_tasks = ordinary_tasks.count()

        completed_tasks = (
            results
            .filter(is_correct=True)
            .values("task_id")
            .distinct()
            .count()
        )

        completed_tasks = min(completed_tasks, total_tasks)
        average_score = results.aggregate(value=Avg("score"))["value"]

        topic_stats = (
            Result.objects
            .filter(
                user=request.user,
                task__type__in=task_types,
            )
            .values("task__topic_id", "task__topic__title")
            .annotate(
                attempts=Count("id"),
                errors=Count("id", filter=Q(is_correct=False)),
            )
            .order_by("-errors", "task__topic__title")
        )

        weak_topics = []

        for item in topic_stats:
            error_percent = round(
                item["errors"] / item["attempts"] * 100
            )

            if item["errors"] > 0:
                topic_title = item["task__topic__title"]
                weak_topics.append({
                    "topic_id": item["task__topic_id"],
                    "topic": topic_title,
                    "attempts": item["attempts"],
                    "errors": item["errors"],
                    "error_percent": error_percent,
                    "recommendation": (
                        f"Повторите тему «{topic_title}» "
                        "и попробуйте выполнить задания ещё раз."
                    ),
                })

        history = [
            {
                "id": result.id,
                "task": result.task.question_text,
                "topic": result.task.topic.title,
                "is_correct": result.is_correct,
                "score": result.score,
                "answer": result.user_answer,
                "created_at": result.created_at.isoformat(),
            }
            for result in results[:100]
        ]

        quiz_attempts = (
            QuizAttempt.objects
            .filter(
                user=request.user,
                completed_at__isnull=False,
            )
            .select_related("quiz")
            .order_by("-completed_at")[:100]
        )

        quiz_history = [
            {
                "id": attempt.id,
                "quiz": attempt.quiz.title,
                "score_percent": attempt.score_percent,
                "passed": attempt.passed,
                "completed_at": attempt.completed_at.isoformat(),
            }
            for attempt in quiz_attempts
        ]

        return Response({
            "total_tasks": total_tasks,
            "completed_tasks": completed_tasks,
            "progress_percent": (
                round(completed_tasks / total_tasks * 100)
                if total_tasks
                else 0
            ),
            "average_score": (
                round(average_score, 2)
                if average_score is not None
                else 0
            ),
            "attempts_count": results.count(),
            "weak_topics": weak_topics,
            "history": history,
            "quiz_history": quiz_history,
        })
