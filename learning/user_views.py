from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import transaction

from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import ActivityLog, QuizAttempt, StudentGroup, User


def is_teacher_or_admin(user):
    return user.role in ("teacher", "admin")


def serialize_user(user):
    return {
        "id": user.id,
        "username": user.username,
        "email": user.email,
        "role": user.role,
        "is_active": user.is_active,
        "last_login": (
            user.last_login.isoformat()
            if user.last_login
            else None
        ),
        "group_id": user.group_id,
        "group_name": user.group.name if user.group else None,
    }


def serialize_group(group):
    return {
        "id": group.id,
        "name": group.name,
        "student_count": group.students.filter(role="student").count(),
    }


def log_activity(request, action, description):
    ActivityLog.objects.create(
        user=request.user,
        action=action,
        description=description,
        ip_address=request.META.get("REMOTE_ADDR") or None,
    )


class TeacherUsersView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if not is_teacher_or_admin(request.user):
            return Response(
                {
                    "detail": (
                        "Просматривать список пользователей может "
                        "преподаватель или администратор."
                    )
                },
                status=403,
            )

        users = (
            User.objects
            .select_related("group")
            .all()
            .order_by("username")
        )

        return Response([serialize_user(user) for user in users])


class TeacherGroupsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if not is_teacher_or_admin(request.user):
            return Response(
                {
                    "detail": (
                        "Просматривать группы может преподаватель "
                        "или администратор."
                    )
                },
                status=403,
            )

        groups = StudentGroup.objects.all().order_by("name")
        return Response([serialize_group(group) for group in groups])

    def post(self, request):
        if not is_teacher_or_admin(request.user):
            return Response(
                {
                    "detail": (
                        "Создавать группы может преподаватель "
                        "или администратор."
                    )
                },
                status=403,
            )

        name = str(request.data.get("name", "")).strip()

        if not name:
            return Response(
                {"detail": "Введите название группы."},
                status=400,
            )

        if StudentGroup.objects.filter(name__iexact=name).exists():
            return Response(
                {"detail": "Группа с таким названием уже существует."},
                status=400,
            )

        with transaction.atomic():
            group = StudentGroup.objects.create(name=name)
            log_activity(
                request,
                "create",
                f"Создана учебная группа «{group.name}».",
            )

        return Response(serialize_group(group), status=201)


class TeacherGroupDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request, group_id):
        if not is_teacher_or_admin(request.user):
            return Response(
                {
                    "detail": (
                        "Изменять группы может преподаватель "
                        "или администратор."
                    )
                },
                status=403,
            )

        try:
            group = StudentGroup.objects.get(id=group_id)
        except StudentGroup.DoesNotExist:
            return Response(
                {"detail": "Группа не найдена."},
                status=404,
            )

        name = str(request.data.get("name", "")).strip()

        if not name:
            return Response(
                {"detail": "Введите название группы."},
                status=400,
            )

        if (
            StudentGroup.objects
            .filter(name__iexact=name)
            .exclude(id=group.id)
            .exists()
        ):
            return Response(
                {"detail": "Группа с таким названием уже существует."},
                status=400,
            )

        old_name = group.name
        group.name = name
        group.save(update_fields=["name"])

        if old_name != name:
            log_activity(
                request,
                "update",
                f"Название группы изменено: «{old_name}» → «{name}».",
            )

        return Response(serialize_group(group))

    def delete(self, request, group_id):
        if not is_teacher_or_admin(request.user):
            return Response(
                {
                    "detail": (
                        "Удалять группы может преподаватель "
                        "или администратор."
                    )
                },
                status=403,
            )

        try:
            group = StudentGroup.objects.get(id=group_id)
        except StudentGroup.DoesNotExist:
            return Response(
                {"detail": "Группа не найдена."},
                status=404,
            )

        group_name = group.name

        with transaction.atomic():
            group.delete()
            log_activity(
                request,
                "delete",
                f"Удалена учебная группа «{group_name}».",
            )

        return Response(status=204)


class TeacherGroupStudentView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        if not is_teacher_or_admin(request.user):
            return Response(
                {
                    "detail": (
                        "Назначать студентов в группы может "
                        "преподаватель или администратор."
                    )
                },
                status=403,
            )

        try:
            student = User.objects.select_related("group").get(
                id=int(request.data.get("user_id")),
                role="student",
            )
        except (User.DoesNotExist, TypeError, ValueError):
            return Response(
                {"detail": "Студент не найден."},
                status=404,
            )

        group_id = request.data.get("group_id")

        if group_id in (None, ""):
            new_group = None
        else:
            try:
                new_group = StudentGroup.objects.get(id=int(group_id))
            except (StudentGroup.DoesNotExist, TypeError, ValueError):
                return Response(
                    {"detail": "Группа не найдена."},
                    status=404,
                )

        old_group_name = (
            student.group.name if student.group else "без группы"
        )
        new_group_name = new_group.name if new_group else "без группы"

        with transaction.atomic():
            student.group = new_group
            student.save(update_fields=["group"])

            log_activity(
                request,
                "update",
                (
                    f"Для студента «{student.username}» изменена группа: "
                    f"«{old_group_name}» → «{new_group_name}»."
                ),
            )

        return Response(serialize_user(student))


class TeacherQuizResultsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if not is_teacher_or_admin(request.user):
            return Response(
                {
                    "detail": (
                        "Просматривать результаты тестов может "
                        "преподаватель или администратор."
                    )
                },
                status=403,
            )

        attempts = (
            QuizAttempt.objects
            .filter(completed_at__isnull=False)
            .select_related(
                "user",
                "user__group",
                "quiz",
                "quiz__topic",
            )
            .order_by("-completed_at")
        )

        return Response([
            {
                "id": attempt.id,
                "student_id": attempt.user_id,
                "student": attempt.user.username,
                "group_id": attempt.user.group_id,
                "group_name": (
                    attempt.user.group.name
                    if attempt.user.group
                    else None
                ),
                "quiz_id": attempt.quiz_id,
                "quiz": attempt.quiz.title,
                "topic_id": attempt.quiz.topic_id,
                "topic": attempt.quiz.topic.title,
                "score_percent": attempt.score_percent,
                "passed": attempt.passed,
                "completed_at": attempt.completed_at.isoformat(),
            }
            for attempt in attempts
        ])


class UserCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        if request.user.role != "admin":
            return Response(
                {
                    "detail": (
                        "Создавать аккаунты может только администратор."
                    )
                },
                status=403,
            )

        username = str(request.data.get("username", "")).strip()
        email = str(request.data.get("email", "")).strip()
        password = request.data.get("password", "")
        role = request.data.get("role", "student")
        group_id = request.data.get("group_id")

        if not username or not isinstance(password, str) or not password:
            return Response(
                {"detail": "Укажите имя пользователя и пароль."},
                status=400,
            )

        if User.objects.filter(username=username).exists():
            return Response(
                {"detail": "Пользователь с таким именем уже существует."},
                status=400,
            )

        valid_roles = {value for value, _label in User.ROLE_CHOICES}

        if role not in valid_roles:
            return Response(
                {"detail": "Указана неизвестная роль."},
                status=400,
            )

        group = None

        if group_id not in (None, ""):
            if role != "student":
                return Response(
                    {
                        "detail": (
                            "Назначать группу можно только "
                            "пользователю с ролью «Студент»."
                        )
                    },
                    status=400,
                )

            try:
                group = StudentGroup.objects.get(id=int(group_id))
            except (StudentGroup.DoesNotExist, TypeError, ValueError):
                return Response(
                    {"detail": "Указанная группа не найдена."},
                    status=400,
                )

        candidate_user = User(username=username, email=email)

        try:
            validate_password(password, user=candidate_user)
        except ValidationError as error:
            return Response(
                {"detail": list(error.messages)},
                status=400,
            )

        with transaction.atomic():
            user = User.objects.create_user(
                username=username,
                email=email,
                password=password,
                role=role,
                group=group,
            )

            log_activity(
                request,
                "create",
                (
                    f"Создан аккаунт «{user.username}» "
                    f"с ролью «{user.get_role_display()}»."
                ),
            )

        return Response(serialize_user(user), status=201)


class UserManageView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request, user_id):
        if request.user.role != "admin":
            return Response(
                {
                    "detail": (
                        "Управлять аккаунтами может только администратор."
                    )
                },
                status=403,
            )

        try:
            target_user = (
                User.objects
                .select_related("group")
                .get(id=user_id)
            )
        except User.DoesNotExist:
            return Response(
                {"detail": "Пользователь не найден."},
                status=404,
            )

        allowed_fields = {"role", "is_active", "group_id"}

        if not allowed_fields.intersection(request.data.keys()):
            return Response(
                {
                    "detail": (
                        "Передайте роль, статус аккаунта "
                        "и/или учебную группу."
                    )
                },
                status=400,
            )

        new_role = request.data.get("role", target_user.role)
        new_is_active = request.data.get(
            "is_active",
            target_user.is_active,
        )
        new_group = target_user.group

        valid_roles = {value for value, _label in User.ROLE_CHOICES}

        if new_role not in valid_roles:
            return Response(
                {"detail": "Указана неизвестная роль."},
                status=400,
            )

        if not isinstance(new_is_active, bool):
            return Response(
                {"detail": "Статус аккаунта должен быть true или false."},
                status=400,
            )

        if "group_id" in request.data:
            group_id = request.data.get("group_id")

            if group_id in (None, ""):
                new_group = None
            else:
                if new_role != "student":
                    return Response(
                        {
                            "detail": (
                                "Назначать группу можно только "
                                "пользователю с ролью «Студент»."
                            )
                        },
                        status=400,
                    )

                try:
                    new_group = StudentGroup.objects.get(id=int(group_id))
                except (StudentGroup.DoesNotExist, TypeError, ValueError):
                    return Response(
                        {"detail": "Указанная группа не найдена."},
                        status=400,
                    )

        if new_role != "student":
            new_group = None

        if target_user.id == request.user.id:
            if new_role != request.user.role or not new_is_active:
                return Response(
                    {
                        "detail": (
                            "Нельзя изменить собственную роль "
                            "или заблокировать свой аккаунт."
                        )
                    },
                    status=400,
                )

        changes = []

        if target_user.role != new_role:
            old_role = target_user.get_role_display()
            new_role_label = dict(User.ROLE_CHOICES).get(
                new_role,
                new_role,
            )
            changes.append(
                f"роль: «{old_role}» → «{new_role_label}»"
            )

        if target_user.is_active != new_is_active:
            new_status = "активен" if new_is_active else "заблокирован"
            changes.append(f"статус: {new_status}")

        if target_user.group_id != (
            new_group.id if new_group else None
        ):
            old_group_name = (
                target_user.group.name
                if target_user.group
                else "без группы"
            )
            new_group_name = new_group.name if new_group else "без группы"
            changes.append(
                f"группа: «{old_group_name}» → «{new_group_name}»"
            )

        with transaction.atomic():
            target_user.role = new_role
            target_user.is_active = new_is_active
            target_user.group = new_group
            target_user.save(
                update_fields=["role", "is_active", "group"]
            )

            if changes:
                log_activity(
                    request,
                    "update",
                    (
                        f"Изменён аккаунт «{target_user.username}»: "
                        + "; ".join(changes)
                        + "."
                    ),
                )

        return Response(serialize_user(target_user))

    def delete(self, request, user_id):
        if request.user.role != "admin":
            return Response(
                {
                    "detail": (
                        "Удалять аккаунты может только администратор."
                    )
                },
                status=403,
            )

        if request.user.id == user_id:
            return Response(
                {"detail": "Нельзя удалить собственный аккаунт."},
                status=400,
            )

        try:
            target_user = (
                User.objects
                .select_related("group")
                .get(id=user_id)
            )
        except User.DoesNotExist:
            return Response(
                {"detail": "Пользователь не найден."},
                status=404,
            )

        username = target_user.username
        email = target_user.email or "не указан"
        role = target_user.get_role_display()
        group_name = (
            target_user.group.name if target_user.group else "без группы"
        )
        results_count = target_user.results.count()
        quiz_attempts_count = target_user.quiz_attempts.count()

        with transaction.atomic():
            target_user.delete()

            ActivityLog.objects.create(
                user=request.user,
                action="delete",
                description=(
                    f"Безвозвратно удалён аккаунт «{username}» "
                    f"(email: {email}, роль: «{role}», "
                    f"группа: «{group_name}»). "
                    f"Удалены результаты заданий: {results_count}; "
                    f"попытки тестов: {quiz_attempts_count}."
                ),
                ip_address=request.META.get("REMOTE_ADDR") or None,
            )

        return Response({
            "detail": f"Аккаунт «{username}» безвозвратно удалён."
        })


class UserPasswordResetView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, user_id):
        if request.user.role != "admin":
            return Response(
                {
                    "detail": (
                        "Сбрасывать пароли может только администратор."
                    )
                },
                status=403,
            )

        try:
            target_user = User.objects.get(id=user_id)
        except User.DoesNotExist:
            return Response(
                {"detail": "Пользователь не найден."},
                status=404,
            )

        password = request.data.get("password", "")

        if not isinstance(password, str) or not password:
            return Response(
                {"detail": "Введите новый пароль."},
                status=400,
            )

        try:
            validate_password(password, user=target_user)
        except ValidationError as error:
            return Response(
                {"detail": list(error.messages)},
                status=400,
            )

        with transaction.atomic():
            target_user.set_password(password)
            target_user.save(update_fields=["password"])

            log_activity(
                request,
                "update",
                f"Сброшен пароль аккаунта «{target_user.username}».",
            )

        return Response({"detail": "Пароль пользователя обновлён."})
