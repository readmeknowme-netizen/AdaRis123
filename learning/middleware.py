from django.contrib.auth import get_user_model
from django.db.utils import OperationalError, ProgrammingError
from django.http import HttpResponse, JsonResponse
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.tokens import AccessToken


class MaintenanceModeMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def _is_admin_request(self, request):
        user = getattr(request, "user", None)

        if user and user.is_authenticated:
            return getattr(user, "role", "") == "admin"

        authorization = request.META.get("HTTP_AUTHORIZATION", "")
        parts = authorization.split()

        if len(parts) != 2 or parts[0].lower() != "bearer":
            return False

        try:
            token = AccessToken(parts[1])
            user_id = token.get(api_settings.USER_ID_CLAIM)
            User = get_user_model()

            return User.objects.filter(
                pk=user_id,
                is_active=True,
                role="admin",
            ).exists()
        except Exception:
            return False

    def __call__(self, request):
        path = request.path

        allowed_paths = (
            "/admin/",
            "/api/auth/login/",
            "/api/auth/refresh/",
            "/api/system/status/",
            "/static/",
            "/media/",
        )

        if path.startswith(allowed_paths):
            return self.get_response(request)

        if self._is_admin_request(request):
            return self.get_response(request)

        try:
            from .models import SystemSettings

            maintenance_mode = (
                SystemSettings.objects
                .filter(pk=1)
                .values_list("maintenance_mode", flat=True)
                .first()
            )
        except (OperationalError, ProgrammingError):
            maintenance_mode = False

        if not maintenance_mode:
            return self.get_response(request)

        message = "Платформа временно находится на техническом обслуживании."

        if path.startswith("/api/"):
            return JsonResponse({"detail": message}, status=503)

        return HttpResponse(
            f"""<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Техническое обслуживание</title>
</head>
<body style="font-family: Arial, sans-serif; margin: 40px; color: #1f2937">
  <h1>Техническое обслуживание</h1>
  <p>{message}</p>
  <p>Пожалуйста, зайдите позже.</p>
</body>
</html>""",
            status=503,
        )
