from pathlib import Path
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.db import connections
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from .models import (
    FinalExamAttempt,
    Module,
    Task,
    Topic,
)


User = get_user_model()


class DatabaseBackupViewTests(TestCase):
    url = "/api/admin/backup/"

    def setUp(self):
        self.client = APIClient()

    def create_user(self, role):
        return User.objects.create_user(
            username=f"backup-{role}",
            password="test-password-123",
            role=role,
        )

    def test_anonymous_user_cannot_download_backup(self):
        response = self.client.get(self.url)

        self.assertEqual(response.status_code, 401)

    def test_teacher_cannot_download_backup(self):
        teacher = self.create_user("teacher")
        self.client.force_authenticate(user=teacher)

        response = self.client.get(self.url)

        self.assertEqual(response.status_code, 403)

    @override_settings(
        DATABASES={
            "default": {
                "ENGINE": "django.db.backends.postgresql",
                "NAME": "test_aos_db",
                "USER": "aos_app",
                "PASSWORD": "test-password",
                "HOST": "localhost",
                "PORT": "5432",
            }
        }
    )
    @patch("learning.backup_views.subprocess.run")
    @patch("learning.backup_views.shutil.which", return_value="pg_dump")
    def test_admin_downloads_database_backup(
        self,
        mocked_which,
        mocked_run,
    ):
        admin = self.create_user("admin")
        self.client.force_authenticate(user=admin)

        def create_fake_dump(command, **kwargs):
            backup_path = command[command.index("--file") + 1]
            Path(backup_path).write_bytes(b"-- test database backup")

        mocked_run.side_effect = create_fake_dump

        response = self.client.get(self.url)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "application/sql")
        self.assertIn("attachment;", response["Content-Disposition"])
        self.assertEqual(
            b"".join(response.streaming_content),
            b"-- test database backup",
        )
        mocked_run.assert_called_once()

    def test_backup_returns_service_unavailable_for_sqlite(self):
        admin = self.create_user("admin")
        self.client.force_authenticate(user=admin)

        with patch.dict(
            connections["default"].settings_dict,
            {"ENGINE": "django.db.backends.sqlite3"},
        ):
            response = self.client.get(self.url)

        self.assertEqual(response.status_code, 503)


class FinalExamViewTests(TestCase):
    start_url = "/api/final-exam/start/"
    submit_url = "/api/final-exam/submit/"
    tab_event_url = "/api/final-exam/tab-event/"

    def setUp(self):
        self.client = APIClient()
        self.student = User.objects.create_user(
            username="exam-student",
            password="test-password-123",
            role="student",
        )

        module = Module.objects.create(
            title="Модуль для экзамена",
            order=1,
        )
        topic = Topic.objects.create(
            module=module,
            title="Тема для экзамена",
            order=1,
            is_available=True,
        )
        self.task = Task.objects.create(
            topic=topic,
            type="test",
            question_text="Сколько будет 2 + 2?",
            correct_answer={"correct": "4"},
            points=1,
        )

        self.client.force_authenticate(user=self.student)

    def test_student_can_start_final_exam(self):
        response = self.client.post(
            self.start_url,
            {},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["question_count"], 1)
        self.assertEqual(len(response.data["questions"]), 1)
        self.assertTrue(
            FinalExamAttempt.objects.filter(
                id=response.data["attempt_id"],
                user=self.student,
            ).exists()
        )

    def test_non_student_cannot_start_final_exam(self):
        teacher = User.objects.create_user(
            username="exam-teacher",
            password="test-password-123",
            role="teacher",
        )
        self.client.force_authenticate(user=teacher)

        response = self.client.post(
            self.start_url,
            {},
            format="json",
        )

        self.assertEqual(response.status_code, 403)

    def test_student_can_record_hidden_tab_event(self):
        start_response = self.client.post(
            self.start_url,
            {},
            format="json",
        )
        attempt_id = start_response.data["attempt_id"]

        response = self.client.post(
            self.tab_event_url,
            {
                "attempt_id": attempt_id,
                "event": "tab_hidden",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["tab_switch_count"], 1)

        attempt = FinalExamAttempt.objects.get(id=attempt_id)
        self.assertEqual(attempt.tab_switch_count, 1)

    def test_student_can_submit_final_exam(self):
        start_response = self.client.post(
            self.start_url,
            {},
            format="json",
        )
        attempt_id = start_response.data["attempt_id"]

        response = self.client.post(
            self.submit_url,
            {
                "attempt_id": attempt_id,
                "answers": {
                    str(self.task.id): {"value": "4"},
                },
            },
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["score_percent"], 100)
        self.assertTrue(response.data["passed"])

    def test_student_cannot_submit_same_attempt_twice(self):
        start_response = self.client.post(
            self.start_url,
            {},
            format="json",
        )
        attempt_id = start_response.data["attempt_id"]
        payload = {
            "attempt_id": attempt_id,
            "answers": {
                str(self.task.id): {"value": "4"},
            },
        }

        first_response = self.client.post(
            self.submit_url,
            payload,
            format="json",
        )
        second_response = self.client.post(
            self.submit_url,
            payload,
            format="json",
        )

        self.assertEqual(first_response.status_code, 200)
        self.assertEqual(second_response.status_code, 400)

    def test_student_cannot_submit_another_users_attempt(self):
        start_response = self.client.post(
            self.start_url,
            {},
            format="json",
        )
        attempt_id = start_response.data["attempt_id"]

        another_student = User.objects.create_user(
            username="another-exam-student",
            password="test-password-123",
            role="student",
        )
        self.client.force_authenticate(user=another_student)

        response = self.client.post(
            self.submit_url,
            {
                "attempt_id": attempt_id,
                "answers": {
                    str(self.task.id): {"value": "4"},
                },
            },
            format="json",
        )

        self.assertEqual(response.status_code, 404)
