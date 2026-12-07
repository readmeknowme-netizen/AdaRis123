from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.validators import EmailValidator
from django.db import transaction

from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import ActivityLog, SystemSettings, User


class RegistrationView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        settings_object = SystemSettings.load()

        return Response({
            "enabled": settings_object.allow_self_registration,
        })

    def post(self, request):
        settings_object = SystemSettings.load()

        if not settings_object.allow_self_registration:
            return Response(
                {"detail": "Самостоятельная регистрация сейчас отключена."},
                status=403,
            )

        username_value = request.data.get("username", "")
        email_value = request.data.get("email", "")
        password = request.data.get("password", "")

        if not isinstance(username_value, str):
            return Response(
                {"detail": "Логин должен быть текстом."},
                status=400,
            )

        if not isinstance(email_value, str):
            return Response(
                {"detail": "Email должен быть текстом."},
                status=400,
            )

        if not isinstance(password, str) or not password:
            return Response(
                {"detail": "Введите пароль."},
                status=400,
            )

        username = username_value.strip()
        email = email_value.strip()

        if not username:
            return Response(
                {"detail": "Введите логин."},
                status=400,
            )

        username_field = User._meta.get_field("username")

        try:
            username_field.clean(username, None)
        except ValidationError as error:
            return Response(
                {"detail": error.messages},
                status=400,
            )

        if User.objects.filter(username__iexact=username).exists():
            return Response(
                {"detail": "Пользователь с таким логином уже существует."},
                status=400,
            )

        if email:
            try:
                EmailValidator()(email)
            except ValidationError:
                return Response(
                    {"detail": "Введите корректный адрес электронной почты."},
                    status=400,
                )

        candidate_user = User(
            username=username,
            email=email,
            role="student",
        )

        try:
            validate_password(password, user=candidate_user)
        except ValidationError as error:
            return Response(
                {"detail": error.messages},
                status=400,
            )

        with transaction.atomic():
            user = User.objects.create_user(
                username=username,
                email=email,
                password=password,
                role="student",
            )

            ActivityLog.objects.create(
                user=user,
                action="create",
                description=(
                    f"Самостоятельно создан аккаунт обучающегося "
                    f"«{user.username}»."
                ),
                ip_address=request.META.get("REMOTE_ADDR") or None,
            )

        return Response(
            {"detail": "Аккаунт создан. Теперь войдите с вашим логином и паролем."},
            status=201,
        )
