from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError

from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import SystemSettings


User = get_user_model()


class RegistrationView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        enabled = SystemSettings.objects.filter(pk=1).values_list(
            "allow_self_registration",
            flat=True,
        ).first()

        return Response({"enabled": bool(enabled)})

    def post(self, request):
        enabled = SystemSettings.objects.filter(pk=1).values_list(
            "allow_self_registration",
            flat=True,
        ).first()

        if not enabled:
            return Response(
                {"detail": "Самостоятельная регистрация отключена."},
                status=403,
            )

        username = request.data.get("username", "")
        email = request.data.get("email", "")
        password = request.data.get("password", "")

        if not isinstance(username, str) or not username.strip():
            return Response(
                {"detail": "Введите имя пользователя."},
                status=400,
            )

        if not isinstance(email, str):
            return Response(
                {"detail": "Проверьте адрес электронной почты."},
                status=400,
            )

        if not isinstance(password, str) or not password:
            return Response(
                {"detail": "Введите пароль."},
                status=400,
            )

        username = username.strip()
        email = email.strip()

        if User.objects.filter(username__iexact=username).exists():
            return Response(
                {"detail": "Пользователь с таким именем уже существует."},
                status=400,
            )

        username_field = User._meta.get_field(User.USERNAME_FIELD)

        try:
            username_field.clean(username, None)

            if email:
                User._meta.get_field("email").clean(email, None)

            candidate = User(
                username=username,
                email=email,
            )
            validate_password(password, user=candidate)
        except ValidationError as error:
            return Response(
                {"detail": list(error.messages)},
                status=400,
            )

        user = User.objects.create_user(
            username=username,
            email=email,
            password=password,
            role="student",
        )

        return Response(
            {
                "id": user.id,
                "username": user.username,
                "email": user.email,
                "role": user.role,
            },
            status=201,
        )
