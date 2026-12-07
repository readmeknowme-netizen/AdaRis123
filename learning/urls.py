from django.urls import include, path
from rest_framework.routers import DefaultRouter

from . import views
from .admin_views import (
    ActivityLogListView,
    SystemSettingsView,
    SystemStatusView,
)
from .auth_views import RegistrationView
from .backup_views import DatabaseBackupView
from .capture_views import CaptureImportView, CaptureTaskSubmitView
from .exam_views import (
    FinalExamStartView,
    FinalExamSubmitView,
    FinalExamTabEventView,
)
from .media_views import TopicImageUploadView
from .task_submission_views import (
    TaskCliSubmitView,
    TaskScreenshotUploadView,
)
from .user_views import (
    TeacherGroupDetailView,
    TeacherGroupsView,
    TeacherGroupStudentView,
    TeacherQuizResultsView,
    TeacherUsersView,
    UserCreateView,
    UserManageView,
    UserPasswordResetView,
)


router = DefaultRouter()
router.register("modules", views.ModuleViewSet, basename="module")
router.register("topics", views.TopicViewSet, basename="topic")
router.register("tasks", views.TaskViewSet, basename="task")
router.register("quizzes", views.QuizViewSet, basename="quiz")
router.register("glossary", views.GlossaryViewSet, basename="glossary")


urlpatterns = [
    path(
        "auth/register/",
        RegistrationView.as_view(),
        name="auth-register",
    ),
    path(
        "topics/upload-image/",
        TopicImageUploadView.as_view(),
        name="topic-image-upload",
    ),
    path(
        "captures/import/",
        CaptureImportView.as_view(),
        name="capture-import",
    ),
    path(
        "tasks/<int:task_id>/submit-capture/",
        CaptureTaskSubmitView.as_view(),
        name="task-capture-submit",
    ),
    path(
        "tasks/<int:task_id>/upload-screenshot/",
        TaskScreenshotUploadView.as_view(),
        name="task-screenshot-upload",
    ),
    path(
        "tasks/<int:task_id>/submit-cli/",
        TaskCliSubmitView.as_view(),
        name="task-cli-submit",
    ),
    path("", include(router.urls)),
    path(
        "system/status/",
        SystemStatusView.as_view(),
        name="system-status",
    ),
    path(
        "admin/backup/",
        DatabaseBackupView.as_view(),
        name="database-backup",
    ),
    path(
        "admin/settings/",
        SystemSettingsView.as_view(),
        name="admin-settings",
    ),
    path(
        "admin/activity-logs/",
        ActivityLogListView.as_view(),
        name="admin-activity-logs",
    ),
    path(
        "knowledge-map/",
        views.KnowledgeMapView.as_view(),
        name="knowledge-map",
    ),
    path(
        "me/",
        views.CurrentUserView.as_view(),
        name="current-user",
    ),
    path(
        "teacher/results/",
        views.TeacherResultsView.as_view(),
        name="teacher-results",
    ),
    path(
        "teacher/analytics/",
        views.TeacherAnalyticsView.as_view(),
        name="teacher-analytics",
    ),
    path(
        "teacher/quiz-results/",
        TeacherQuizResultsView.as_view(),
        name="teacher-quiz-results",
    ),
    path(
        "teacher/users/",
        TeacherUsersView.as_view(),
        name="teacher-users",
    ),
    path(
        "teacher/users/create/",
        UserCreateView.as_view(),
        name="user-create",
    ),
    path(
        "teacher/users/<int:user_id>/password/",
        UserPasswordResetView.as_view(),
        name="user-password-reset",
    ),
    path(
        "teacher/users/<int:user_id>/",
        UserManageView.as_view(),
        name="user-manage",
    ),
    path(
        "teacher/groups/",
        TeacherGroupsView.as_view(),
        name="teacher-groups",
    ),
    path(
        "teacher/groups/<int:group_id>/",
        TeacherGroupDetailView.as_view(),
        name="teacher-group-detail",
    ),
    path(
        "teacher/group-students/",
        TeacherGroupStudentView.as_view(),
        name="teacher-group-students",
    ),
    path(
        "student/stats/",
        views.StudentStatsView.as_view(),
        name="student-stats",
    ),
    path(
        "final-exam/start/",
        FinalExamStartView.as_view(),
        name="final-exam-start",
    ),
    path(
        "final-exam/submit/",
        FinalExamSubmitView.as_view(),
        name="final-exam-submit",
    ),
    path(
        "final-exam/tab-event/",
        FinalExamTabEventView.as_view(),
        name="final-exam-tab-event",
    ),
]
