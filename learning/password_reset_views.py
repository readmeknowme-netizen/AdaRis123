import logging
from urllib.parse import urlencode
from uuid import uuid4

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError
from django.core.mail import send_mail
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView


logger = logging.getLogger(__name__)
User = get_user_model()

RESET_REQUEST_MESSAGE = (
    "Если активный аккаунт с таким email существует, "
    "на него отправлена ссылка для восстановления пароля."
)


class PasswordResetRequestView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        email = request.data.get("email", "")

        if not isinstance(email, str):
            return Response({"detail": RESET_REQUEST_MESSAGE})

        email = email.strip()

        if not email:
            return Response({"detail": RESET_REQUEST_MESSAGE})

        frontend_url = getattr(
            settings,
            "FRONTEND_URL",
            "http://localhost:5173",
        ).rstrip("/")

        users = User.objects.filter(
            email__iexact=email,
            is_active=True,
        )

        for user in users:
            if not user.has_usable_password():
                continue

            uid = urlsafe_base64_encode(force_bytes(user.pk))
            token = default_token_generator.make_token(user)
            query = urlencode({
                "password_reset": "1",
                "uid": uid,
                "token": token,
            })
            reset_url = f"{frontend_url}/?{query}"

            message = (
                f"Здравствуйте, {user.get_username()}!\n\n"
                "Чтобы задать новый пароль, откройте ссылку:\n"
                f"{reset_url}\n\n"
                "Если вы не запрашивали восстановление пароля, "
                "просто проигнорируйте это письмо."
            )

            try:
                send_mail(
                    subject="Восстановление пароля",
                    message=message,
                    from_email=getattr(
                        settings,
                        "DEFAULT_FROM_EMAIL",
                        None,
                    ),
                    recipient_list=[user.email],
                    fail_silently=False,
                )
            except Exception:
                # Не раскрываем через API, зарегистрирован ли этот email.
                logger.exception(
                    "Не удалось отправить письмо для сброса пароля."
                )

        return Response({"detail": RESET_REQUEST_MESSAGE})


class PasswordResetConfirmView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        uid = request.data.get("uid", "")
        token = request.data.get("token", "")
        password = request.data.get("password", "")

        if not all(
            isinstance(value, str) and value
            for value in (uid, token, password)
        ):
            return Response(
                {"detail": "Ссылка недействительна или уже использована."},
                status=400,
            )

        try:
            user_id = force_str(urlsafe_base64_decode(uid))
            user = User.objects.get(pk=user_id, is_active=True)
        except (
            TypeError,
            ValueError,
            OverflowError,
            User.DoesNotExist,
        ):
            return Response(
                {"detail": "Ссылка недействительна или уже использована."},
                status=400,
            )

        if not default_token_generator.check_token(user, token):
            return Response(
                {
                    "detail": (
                        "Ссылка недействительна, устарела "
                        "или уже использована."
                    )
                },
                status=400,
            )

        try:
            validate_password(password, user=user)
        except ValidationError as error:
            return Response(
                {"detail": error.messages},
                status=400,
            )

        user.set_password(password)
        user.save(update_fields=["password"])

        return Response({
            "detail": (
                "Пароль изменён. Теперь войдите с новым паролем."
            )
        })
