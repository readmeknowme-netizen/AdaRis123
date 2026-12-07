from django.contrib import admin
from django.contrib.admin.sites import NotRegistered
from django.contrib.auth.admin import UserAdmin

from .models import (
    ActivityLog,
    GlossaryTerm,
    Module,
    Quiz,
    QuizAttempt,
    Result,
    SystemSettings,
    Task,
    Topic,
    User,
)


try:
    admin.site.unregister(User)
except NotRegistered:
    pass


@admin.register(User)
class CustomUserAdmin(UserAdmin):
    list_display = (
        "username",
        "email",
        "role",
        "is_active",
        "is_staff",
    )
    list_filter = UserAdmin.list_filter + ("role",)
    search_fields = ("username", "email")
    ordering = ("username",)

    fieldsets = UserAdmin.fieldsets + (
        ("Роль в учебной платформе", {"fields": ("role",)}),
    )
    add_fieldsets = UserAdmin.add_fieldsets + (
        ("Роль в учебной платформе", {"fields": ("role",)}),
    )


class TopicInline(admin.TabularInline):
    model = Topic
    extra = 0
    show_change_link = True
    fields = ("title", "order", "is_available")


class TaskInline(admin.TabularInline):
    model = Task
    extra = 0
    show_change_link = True
    fields = ("type", "question_text", "points")


@admin.register(Module)
class ModuleAdmin(admin.ModelAdmin):
    list_display = ("title", "order")
    search_fields = ("title", "description")
    ordering = ("order", "title")
    inlines = (TopicInline,)


@admin.register(Topic)
class TopicAdmin(admin.ModelAdmin):
    list_display = ("title", "module", "order", "is_available")
    list_filter = ("module", "is_available")
    search_fields = ("title", "module__title")
    ordering = ("module", "order", "title")
    inlines = (TaskInline,)


@admin.register(Task)
class TaskAdmin(admin.ModelAdmin):
    list_display = ("id", "topic", "type", "points")
    list_filter = ("type", "topic__module")
    search_fields = ("question_text", "topic__title")
    ordering = ("topic", "id")


@admin.register(Quiz)
class QuizAdmin(admin.ModelAdmin):
    list_display = (
        "title",
        "topic",
        "question_count",
        "time_limit_minutes",
        "pass_percent",
    )
    list_filter = ("topic__module", "topic")
    search_fields = ("title", "topic__title")
    ordering = ("topic", "title")


@admin.register(QuizAttempt)
class QuizAttemptAdmin(admin.ModelAdmin):
    list_display = (
        "user",
        "quiz",
        "score_percent",
        "passed",
        "started_at",
        "completed_at",
    )
    list_filter = ("passed", "quiz")
    search_fields = ("user__username", "quiz__title")
    ordering = ("-started_at",)
    readonly_fields = ("started_at",)


@admin.register(Result)
class ResultAdmin(admin.ModelAdmin):
    list_display = ("user", "task", "is_correct", "score", "created_at")
    list_filter = ("is_correct", "task__type")
    search_fields = ("user__username", "task__question_text")
    ordering = ("-created_at",)
    readonly_fields = ("created_at",)


@admin.register(GlossaryTerm)
class GlossaryTermAdmin(admin.ModelAdmin):
    list_display = ("term", "module")
    list_filter = ("module",)
    search_fields = ("term", "definition", "module__title")
    ordering = ("term",)


@admin.register(SystemSettings)
class SystemSettingsAdmin(admin.ModelAdmin):
    list_display = (
        "default_pass_percent",
        "default_time_limit_minutes",
        "max_time_limit_minutes",
        "allow_self_registration",
        "maintenance_mode",
        "updated_at",
    )
    readonly_fields = ("updated_at",)

    fieldsets = (
        (
            "Настройки тестов",
            {
                "fields": (
                    "default_pass_percent",
                    "default_time_limit_minutes",
                    "max_time_limit_minutes",
                )
            },
        ),
        (
            "Настройки платформы",
            {
                "fields": (
                    "allow_self_registration",
                    "maintenance_mode",
                )
            },
        ),
        ("Служебная информация", {"fields": ("updated_at",)}),
    )

    def has_add_permission(self, request):
        return (
            super().has_add_permission(request)
            and not SystemSettings.objects.exists()
        )

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(ActivityLog)
class ActivityLogAdmin(admin.ModelAdmin):
    list_display = ("created_at", "user", "action", "description", "ip_address")
    list_filter = ("action", "created_at")
    search_fields = ("user__username", "description", "ip_address")
    ordering = ("-created_at",)
    list_select_related = ("user",)
    readonly_fields = (
        "user",
        "action",
        "description",
        "ip_address",
        "created_at",
    )

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
