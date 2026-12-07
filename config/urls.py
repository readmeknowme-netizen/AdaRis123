from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.contrib.auth.models import update_last_login
from django.urls import include, path

from learning import views
from learning.models import ActivityLog
from learning.password_reset_views import (
    PasswordResetConfirmView,
    PasswordResetRequestView,
)
from learning.registration_views import RegistrationView
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.views import (
    TokenObtainPairView,
    TokenRefreshView,
)


class LoginSerializer(TokenObtainPairSerializer):
    def validate(self, attrs):
        data = super().validate(attrs)

        if not api_settings.UPDATE_LAST_LOGIN:
            update_last_login(None, self.user)

        request = self.context.get("request")
        ip_address = request.META.get("REMOTE_ADDR") if request else None

        ActivityLog.objects.create(
            user=self.user,
            action="login",
            description="Успешный вход в систему",
            ip_address=ip_address,
        )

        return data


class LoginView(TokenObtainPairView):
    serializer_class = LoginSerializer


urlpatterns = [
    path("admin/", admin.site.urls),
    path(
        "api/check-subnet/",
        views.check_subnet_api,
        name="check_subnet",
    ),
    path(
        "subnet-test/",
        views.subnet_test_page,
        name="subnet_test",
    ),
    path("api/", include("learning.urls")),
    path(
        "api/auth/login/",
        LoginView.as_view(),
        name="token_obtain_pair",
    ),
    path(
        "api/auth/refresh/",
        TokenRefreshView.as_view(),
        name="token_refresh",
    ),
    path(
        "api/auth/register/",
        RegistrationView.as_view(),
        name="register",
    ),
    path(
        "api/auth/password-reset/",
        PasswordResetRequestView.as_view(),
        name="password_reset",
    ),
    path(
        "api/auth/password-reset/confirm/",
        PasswordResetConfirmView.as_view(),
        name="password_reset_confirm",
    ),
]

if settings.DEBUG:
    urlpatterns += static(
        settings.MEDIA_URL,
        document_root=settings.MEDIA_ROOT,
    )
