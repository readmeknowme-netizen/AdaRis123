from django.utils import timezone


def is_task_closed_for_student(user, task, now=None):
    """Проверяет дедлайн темы для обучающегося."""
    if user.role != "student":
        return False

    deadline = task.topic.deadline_at

    if deadline is None:
        return False

    return (now or timezone.now()) >= deadline


def get_task_deadline_data(user, task, now=None):
    """Возвращает данные о дедлайне для страницы задания."""
    now = now or timezone.now()
    deadline = task.topic.deadline_at
    applies = user.role == "student"

    return {
        "deadline_at": deadline.isoformat() if deadline else None,
        "deadline_applies": applies,
        "is_closed": bool(
            applies
            and deadline is not None
            and now >= deadline
        ),
    }
