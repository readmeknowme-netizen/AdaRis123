from rest_framework import serializers
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import ActivityLog, SystemSettings


class SystemStatusView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        maintenance_mode = (
            SystemSettings.objects
            .filter(pk=1)
            .values_list("maintenance_mode", flat=True)
            .first()
        )

        is_admin = (
            request.user.is_authenticated
            and getattr(request.user, "role", "") == "admin"
        )

        return Response({
            "maintenance_mode": bool(maintenance_mode),
            "is_admin": is_admin,
        })


class SystemSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = SystemSettings
        fields = (
            "default_pass_percent",
            "default_time_limit_minutes",
            "max_time_limit_minutes",
            "allow_self_registration",
            "maintenance_mode",
            "updated_at",
        )
        read_only_fields = ("updated_at",)

    def validate(self, attrs):
        default_time = attrs.get(
            "default_time_limit_minutes",
            self.instance.default_time_limit_minutes,
        )
        max_time = attrs.get(
            "max_time_limit_minutes",
            self.instance.max_time_limit_minutes,
        )

        if default_time > max_time:
            raise serializers.ValidationError({
                "default_time_limit_minutes": (
                    "Время теста по умолчанию не может превышать "
                    "максимальное время."
                )
            })

        return attrs


class ActivityLogSerializer(serializers.ModelSerializer):
    username = serializers.CharField(
        source="user.username",
        read_only=True,
        default=None,
    )

    class Meta:
        model = ActivityLog
        fields = (
            "id",
            "username",
            "action",
            "description",
            "ip_address",
            "created_at",
        )


class AdminOnlyAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def is_admin(self, request):
        return getattr(request.user, "role", None) == "admin"

    def forbidden_response(self):
        return Response(
            {"detail": "Доступ разрешён только администратору."},
            status=403,
        )


class SystemSettingsView(AdminOnlyAPIView):
    def get(self, request):
        if not self.is_admin(request):
            return self.forbidden_response()

        settings_object = SystemSettings.load()
        serializer = SystemSettingsSerializer(settings_object)
        return Response(serializer.data)

    def patch(self, request):
        if not self.is_admin(request):
            return self.forbidden_response()

        settings_object = SystemSettings.load()
        serializer = SystemSettingsSerializer(
            settings_object,
            data=request.data,
            partial=True,
        )

        if not serializer.is_valid():
            return Response(serializer.errors, status=400)

        serializer.save()

        changed_fields = ", ".join(serializer.validated_data.keys())
        ActivityLog.objects.create(
            user=request.user,
            action="update",
            description=(
                "Администратор изменил системные настройки: "
                f"{changed_fields}"
            ),
            ip_address=request.META.get("REMOTE_ADDR"),
        )

        return Response(serializer.data)


class ActivityLogListView(AdminOnlyAPIView):
    def get(self, request):
        if not self.is_admin(request):
            return self.forbidden_response()

        logs = (
            ActivityLog.objects
            .select_related("user")
            .order_by("-created_at")[:200]
        )

        serializer = ActivityLogSerializer(logs, many=True)
        return Response(serializer.data)
