import logging

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.mail import send_mail
from django.db.models.signals import post_save
from django.dispatch import receiver
from django.utils import timezone

from .models import QuizAttempt


logger = logging.getLogger(__name__)
User = get_user_model()

ROLE_LABELS = dict(User.ROLE_CHOICES)


def notifications_enabled():
    return getattr(settings, "NOTIFICATIONS_ENABLED", True)


def send_notification(subject, message, recipients):
    if not notifications_enabled():
        return

    clean_recipients = [
        email.strip()
        for email in recipients
        if isinstance(email, str) and email.strip()
    ]

    if not clean_recipients:
        return

    try:
        send_mail(
            subject,
            message,
            settings.DEFAULT_FROM_EMAIL,
            clean_recipients,
            fail_silently=False,
        )
    except Exception:
        # Ошибка почты не должна ломать сохранение данных приложения.
        logger.exception("Не удалось отправить письмо: %s", subject)


@receiver(post_save, sender=User)
def notify_account_created(sender, instance, created, raw=False, **kwargs):
    if raw or not created:
        return

    if instance.role not in ("student", "teacher"):
        return

    if not instance.email:
        return

    role_label = ROLE_LABELS.get(instance.role, instance.role)
    login_page = "http://localhost:5173"

    subject = "АОС: учебный аккаунт создан"
    message = (
        f"Здравствуйте!\n\n"
        f"Для вас создан аккаунт на платформе АОС.\n"
        f"Логин: {instance.username}\n"
        f"Роль: {role_label}\n\n"
        f"Войдите по адресу: {login_page}\n"
        f"Пароль выдаёт администратор платформы. "
        f"Если вы забыли пароль, обратитесь к администратору.\n\n"
        f"Письмо отправлено автоматически, отвечать на него не нужно."
    )

    send_notification(subject, message, [instance.email])


@receiver(post_save, sender=QuizAttempt)
def notify_quiz_completed(
    sender,
    instance,
    created,
    raw=False,
    update_fields=None,
    **kwargs,
):
    if raw or created:
        return

    if not update_fields or "completed_at" not in update_fields:
        return

    if instance.completed_at is None:
        return

    quiz = instance.quiz
    student = instance.user
    completed_at = timezone.localtime(instance.completed_at)
    completed_label = completed_at.strftime("%d.%m.%Y %H:%M")
    result_label = "пройден" if instance.passed else "не пройден"

    student_subject = f"АОС: результат теста «{quiz.title}»"
    student_message = (
        f"Здравствуйте, {student.username}!\n\n"
        f"Вы завершили тест «{quiz.title}».\n"
        f"Результат: {instance.score_percent}%\n"
        f"Проходной балл: {quiz.pass_percent}%\n"
        f"Итог: тест {result_label}.\n"
        f"Время завершения: {completed_label}\n\n"
        f"Подробный разбор ответов доступен в вашем кабинете."
    )

    send_notification(student_subject, student_message, [student.email])

    teacher_emails = list(
        User.objects
        .filter(role="teacher", is_active=True)
        .exclude(email="")
        .values_list("email", flat=True)
    )

    teacher_subject = (
        f"АОС: {student.username} завершил тест «{quiz.title}»"
    )
    teacher_message = (
        f"Обучающийся: {student.username}\n"
        f"Тест: {quiz.title}\n"
        f"Тема: {quiz.topic.title}\n"
        f"Результат: {instance.score_percent}% "
        f"(проходной балл {quiz.pass_percent}%)\n"
        f"Итог: тест {result_label}.\n"
        f"Время завершения: {completed_label}\n\n"
        f"Письмо отправлено автоматически."
    )

    send_notification(teacher_subject, teacher_message, teacher_emails)
