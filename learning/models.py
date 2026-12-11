from django.contrib.auth.models import AbstractUser
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models


class User(AbstractUser):
    ROLE_CHOICES = [
        ("student", "Студент"),
        ("teacher", "Преподаватель"),
        ("admin", "Администратор"),
    ]

    role = models.CharField(
        max_length=20,
        choices=ROLE_CHOICES,
        default="student",
    )
    group = models.ForeignKey(
        "StudentGroup",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="students",
        verbose_name="Учебная группа",
    )


class StudentGroup(models.Model):
    name = models.CharField(
        max_length=100,
        unique=True,
        verbose_name="Название группы",
    )
    created_at = models.DateTimeField(
        auto_now_add=True,
        verbose_name="Дата создания",
    )

    class Meta:
        ordering = ["name"]
        verbose_name = "Учебная группа"
        verbose_name_plural = "Учебные группы"

    def __str__(self):
        return self.name


class Module(models.Model):
    title = models.CharField(
        max_length=200,
        verbose_name="Название модуля",
    )
    order = models.IntegerField(
        default=0,
        verbose_name="Порядок",
    )
    description = models.TextField(
        blank=True,
        verbose_name="Описание",
    )

    def __str__(self):
        return self.title


class Topic(models.Model):
    module = models.ForeignKey(
        Module,
        on_delete=models.CASCADE,
        related_name="topics",
        verbose_name="Модуль",
    )
    title = models.CharField(
        max_length=200,
        verbose_name="Название темы",
    )
    content_html = models.TextField(
        blank=True,
        verbose_name="Содержание",
    )
    order = models.IntegerField(
        default=0,
        verbose_name="Порядок",
    )
    is_available = models.BooleanField(
        default=True,
        verbose_name="Доступна обучающимся",
    )
    opens_at = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name="Дата и время открытия",
    )
    deadline_at = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name="Дедлайн",
    )

    def __str__(self):
        return self.title


class Task(models.Model):
    TYPE_CHOICES = (
        ("test", "Тест"),
        ("text", "Текстовое задание"),
        ("calc", "Расчётная задача"),
        ("cli", "Эмуляция CLI"),
        ("subnet", "Калькулятор подсетей"),
        ("scheme", "Интерактивная схема"),
        ("capture", "Анализ сетевого захвата"),
    )

    topic = models.ForeignKey(
        Topic,
        on_delete=models.CASCADE,
        related_name="tasks",
        verbose_name="Тема",
    )
    type = models.CharField(
        max_length=20,
        choices=TYPE_CHOICES,
        verbose_name="Тип задания",
    )
    question_text = models.TextField(
        verbose_name="Текст задания",
    )
    expected_text_answer = models.TextField(
        blank=True,
        default="",
        verbose_name="Эталонный текстовый ответ",
    )
    correct_answer = models.JSONField(
        default=dict,
        blank=True,
        verbose_name="Структурированный ответ",
    )
    scheme_data = models.JSONField(
        default=dict,
        blank=True,
        verbose_name="Данные интерактивной схемы",
    )
    time_limit_minutes = models.PositiveIntegerField(
        default=10,
        validators=[
            MinValueValidator(1),
            MaxValueValidator(120),
        ],
        verbose_name="Лимит времени в минутах",
    )
    explanation = models.TextField(
        blank=True,
        verbose_name="Объяснение ответа",
    )
    recommendation = models.TextField(
        blank=True,
        verbose_name="Рекомендация обучающемуся",
    )
    points = models.IntegerField(
        default=1,
        verbose_name="Баллы",
    )
    ip_address = models.CharField(
        max_length=15,
        blank=True,
        verbose_name="IP-адрес",
    )
    mask_prefix = models.IntegerField(
        blank=True,
        null=True,
        verbose_name="Маска (префикс)",
    )

    def __str__(self):
        return f"Задание #{self.id} ({self.type})"


class TaskAttempt(models.Model):
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="task_attempts",
        verbose_name="Обучающийся",
    )
    task = models.ForeignKey(
        Task,
        on_delete=models.CASCADE,
        related_name="attempts",
        verbose_name="Задание",
    )
    started_at = models.DateTimeField(
        auto_now_add=True,
        verbose_name="Начало выполнения",
    )
    completed_at = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name="Завершение выполнения",
    )

    class Meta:
        ordering = ["-started_at"]
        verbose_name = "Попытка выполнения задания"
        verbose_name_plural = "Попытки выполнения заданий"

    def __str__(self):
        return f"{self.user} — задание #{self.task_id}"


class Quiz(models.Model):
    topic = models.ForeignKey(
        Topic,
        on_delete=models.CASCADE,
        related_name="quizzes",
        verbose_name="Тема",
    )
    task = models.OneToOneField(
        Task,
        on_delete=models.CASCADE,
        related_name="quiz",
        null=True,
        blank=True,
        verbose_name="Вопрос теста",
    )
    title = models.CharField(
        max_length=200,
        verbose_name="Название теста",
    )
    question_count = models.PositiveIntegerField(
        default=5,
        verbose_name="Количество вопросов",
    )
    time_limit_minutes = models.PositiveIntegerField(
        default=10,
        validators=[
            MinValueValidator(1),
            MaxValueValidator(120),
        ],
        verbose_name="Лимит времени в минутах",
    )
    pass_percent = models.PositiveIntegerField(
        default=70,
        validators=[
            MinValueValidator(0),
            MaxValueValidator(100),
        ],
        verbose_name="Проходной балл в процентах",
    )

    def __str__(self):
        return self.title


class QuizAttempt(models.Model):
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="quiz_attempts",
        verbose_name="Обучающийся",
    )
    quiz = models.ForeignKey(
        Quiz,
        on_delete=models.CASCADE,
        related_name="attempts",
        verbose_name="Тест",
    )
    question_ids = models.JSONField(
        default=list,
        verbose_name="Выбранные вопросы",
    )
    answers = models.JSONField(
        default=dict,
        verbose_name="Ответы",
    )
    started_at = models.DateTimeField(
        auto_now_add=True,
        verbose_name="Начало попытки",
    )
    completed_at = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name="Завершение попытки",
    )
    score_percent = models.PositiveIntegerField(
        default=0,
        verbose_name="Результат в процентах",
    )
    passed = models.BooleanField(
        default=False,
        verbose_name="Тест пройден",
    )

    def __str__(self):
        return f"{self.user} — {self.quiz}"


class FinalExamAttempt(models.Model):
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="final_exam_attempts",
        verbose_name="Обучающийся",
    )
    question_ids = models.JSONField(
        default=list,
        verbose_name="Выбранные вопросы",
    )
    answers = models.JSONField(
        default=dict,
        verbose_name="Ответы",
    )
    started_at = models.DateTimeField(
        auto_now_add=True,
        verbose_name="Начало экзамена",
    )
    completed_at = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name="Завершение экзамена",
    )
    time_limit_minutes = models.PositiveIntegerField(
        default=60,
        verbose_name="Лимит времени в минутах",
    )
    pass_percent = models.PositiveIntegerField(
        default=70,
        validators=[
            MinValueValidator(0),
            MaxValueValidator(100),
        ],
        verbose_name="Проходной балл в процентах",
    )
    score_percent = models.PositiveIntegerField(
        default=0,
        verbose_name="Результат в процентах",
    )
    passed = models.BooleanField(
        default=False,
        verbose_name="Экзамен сдан",
    )
    tab_switch_count = models.PositiveIntegerField(
        default=0,
        verbose_name="События потери видимости вкладки",
    )

    class Meta:
        ordering = ["-started_at"]
        verbose_name = "Попытка итогового экзамена"
        verbose_name_plural = "Попытки итогового экзамена"

    def __str__(self):
        return f"{self.user} — итоговый экзамен #{self.id}"


class Result(models.Model):
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="results",
        null=True,
        blank=True,
    )
    task = models.ForeignKey(
        Task,
        on_delete=models.CASCADE,
        related_name="results",
    )
    user_answer = models.JSONField(default=dict)
    is_correct = models.BooleanField(default=False)
    score = models.IntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]


class GlossaryTerm(models.Model):
    term = models.CharField(
        max_length=200,
        verbose_name="Термин",
    )
    definition = models.TextField(
        verbose_name="Определение",
    )
    module = models.ForeignKey(
        Module,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="glossary_terms",
        verbose_name="Модуль",
    )

    class Meta:
        ordering = ["term"]
        verbose_name = "Термин глоссария"
        verbose_name_plural = "Глоссарий"

    def __str__(self):
        return self.term


class SystemSettings(models.Model):
    default_pass_percent = models.PositiveIntegerField(
        default=70,
        validators=[
            MinValueValidator(0),
            MaxValueValidator(100),
        ],
        verbose_name="Проходной балл по умолчанию, %",
    )
    default_time_limit_minutes = models.PositiveIntegerField(
        default=10,
        verbose_name="Лимит времени теста по умолчанию, мин",
    )
    max_time_limit_minutes = models.PositiveIntegerField(
        default=120,
        verbose_name="Максимальный лимит времени теста, мин",
    )
    allow_self_registration = models.BooleanField(
        default=False,
        verbose_name="Разрешить самостоятельную регистрацию",
    )
    maintenance_mode = models.BooleanField(
        default=False,
        verbose_name="Режим технического обслуживания",
    )
    updated_at = models.DateTimeField(
        auto_now=True,
        verbose_name="Обновлено",
    )

    class Meta:
        verbose_name = "Системные настройки"
        verbose_name_plural = "Системные настройки"

    def __str__(self):
        return "Системные настройки"

    @classmethod
    def load(cls):
        settings_object, _created = cls.objects.get_or_create(pk=1)
        return settings_object


class ActivityLog(models.Model):
    ACTION_CHOICES = (
        ("login", "Вход в систему"),
        ("logout", "Выход из системы"),
        ("create", "Создание"),
        ("update", "Изменение"),
        ("delete", "Удаление"),
        ("submit", "Отправка ответа"),
    )

    user = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="activity_logs",
        verbose_name="Пользователь",
    )
    action = models.CharField(
        max_length=20,
        choices=ACTION_CHOICES,
        verbose_name="Действие",
    )
    description = models.TextField(
        blank=True,
        verbose_name="Описание",
    )
    ip_address = models.GenericIPAddressField(
        null=True,
        blank=True,
        verbose_name="IP-адрес",
    )
    created_at = models.DateTimeField(
        auto_now_add=True,
        verbose_name="Время",
    )

    class Meta:
        ordering = ["-created_at"]
        verbose_name = "Запись журнала"
        verbose_name_plural = "Журнал действий"

    def __str__(self):
        return f"{self.created_at:%d.%m.%Y %H:%M} — {self.action}"
