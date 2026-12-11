from rest_framework import serializers

from .models import (
    GlossaryTerm,
    Module,
    Quiz,
    QuizAttempt,
    SystemSettings,
    Task,
    Topic,
)
from .scheme_validation import validate_scheme_definition


def is_valid_single_choice_answer(answer_data):
    """Проверяет структуру вопроса с выбором одного ответа."""
    if not isinstance(answer_data, dict):
        return False

    options = answer_data.get("options")
    correct_id = answer_data.get("correct")

    if not isinstance(options, list) or len(options) < 2:
        return False

    if not isinstance(correct_id, str) or not correct_id.strip():
        return False

    option_ids = set()

    for option in options:
        if not isinstance(option, dict):
            return False

        option_id = option.get("id")
        option_text = option.get("text")

        if (
            not isinstance(option_id, str)
            or not option_id.strip()
            or not isinstance(option_text, str)
            or not option_text.strip()
        ):
            return False

        option_ids.add(option_id)

    return len(option_ids) == len(options) and correct_id in option_ids


class ModuleSerializer(serializers.ModelSerializer):
    class Meta:
        model = Module
        fields = [
            "id",
            "title",
            "order",
            "description",
        ]


class TopicSerializer(serializers.ModelSerializer):
    class Meta:
        model = Topic
        fields = [
            "id",
            "module",
            "title",
            "content_html",
            "order",
            "is_available",
            "opens_at",
            "deadline_at",
        ]

    def validate(self, attrs):
        opens_at = attrs.get(
            "opens_at",
            getattr(self.instance, "opens_at", None),
        )
        deadline_at = attrs.get(
            "deadline_at",
            getattr(self.instance, "deadline_at", None),
        )

        if opens_at and deadline_at and deadline_at <= opens_at:
            raise serializers.ValidationError({
                "deadline_at": (
                    "Дедлайн должен быть позже даты и времени открытия."
                )
            })

        return attrs


class TaskSerializer(serializers.ModelSerializer):
    class Meta:
        model = Task
        fields = [
            "id",
            "topic",
            "type",
            "question_text",
            "expected_text_answer",
            "correct_answer",
            "scheme_data",
            "time_limit_minutes",
            "explanation",
            "recommendation",
            "points",
            "ip_address",
            "mask_prefix",
        ]

    def get_fields(self):
        fields = super().get_fields()
        request = self.context.get("request")

        is_teacher = bool(
            request
            and request.user.is_authenticated
            and request.user.role in ("teacher", "admin")
        )

        if not is_teacher:
            fields.pop("expected_text_answer", None)
            fields.pop("correct_answer", None)
            fields.pop("explanation", None)
            fields.pop("recommendation", None)

        return fields

    def validate(self, attrs):
        task_type = attrs.get(
            "type",
            getattr(self.instance, "type", None),
        )
        correct_answer = attrs.get(
            "correct_answer",
            getattr(self.instance, "correct_answer", None),
        )
        expected_text_answer = attrs.get(
            "expected_text_answer",
            getattr(self.instance, "expected_text_answer", ""),
        )

        if task_type == "test":
            if not is_valid_single_choice_answer(correct_answer):
                raise serializers.ValidationError({
                    "correct_answer": (
                        "Для теста укажите минимум два варианта "
                        "в формате options: [{id, text}], а в поле "
                        "correct — id единственного правильного варианта."
                    )
                })

        elif task_type in ("text", "calc"):
            if (
                not isinstance(expected_text_answer, str)
                or not expected_text_answer.strip()
            ):
                raise serializers.ValidationError({
                    "expected_text_answer": (
                        "Введите эталонный текстовый ответ."
                    )
                })

        elif task_type == "scheme":
            scheme_data = attrs.get(
                "scheme_data",
                getattr(self.instance, "scheme_data", None),
            )

            try:
                validate_scheme_definition(
                    scheme_data,
                    correct_answer,
                )
            except ValueError as error:
                raise serializers.ValidationError({
                    "scheme_data": str(error)
                }) from error

        settings_object = SystemSettings.load()
        time_limit = attrs.get(
            "time_limit_minutes",
            getattr(
                self.instance,
                "time_limit_minutes",
                settings_object.default_time_limit_minutes,
            ),
        )

        if time_limit > settings_object.max_time_limit_minutes:
            raise serializers.ValidationError({
                "time_limit_minutes": (
                    "Лимит времени задания не может превышать "
                    f"{settings_object.max_time_limit_minutes} минут."
                )
            })

        return attrs


class QuizSerializer(serializers.ModelSerializer):
    class Meta:
        model = Quiz
        fields = [
            "id",
            "topic",
            "task",
            "title",
            "question_count",
            "time_limit_minutes",
            "pass_percent",
        ]

    def validate(self, attrs):
        settings_object = SystemSettings.load()

        if self.instance is None:
            attrs.setdefault(
                "time_limit_minutes",
                settings_object.default_time_limit_minutes,
            )
            attrs.setdefault(
                "pass_percent",
                settings_object.default_pass_percent,
            )

        time_limit = attrs.get(
            "time_limit_minutes",
            getattr(
                self.instance,
                "time_limit_minutes",
                settings_object.default_time_limit_minutes,
            ),
        )

        if time_limit > settings_object.max_time_limit_minutes:
            raise serializers.ValidationError({
                "time_limit_minutes": (
                    "Лимит времени теста не может превышать "
                    f"{settings_object.max_time_limit_minutes} минут."
                )
            })

        topic = attrs.get(
            "topic",
            getattr(self.instance, "topic", None),
        )
        task = attrs.get(
            "task",
            getattr(self.instance, "task", None),
        )
        question_count = attrs.get(
            "question_count",
            getattr(self.instance, "question_count", None),
        )

        if task is not None:
            if task.type != "test":
                raise serializers.ValidationError({
                    "task": (
                        "Для теста можно выбрать только задание "
                        "типа «Тест»."
                    )
                })

            if topic is not None and task.topic_id != topic.id:
                raise serializers.ValidationError({
                    "task": (
                        "Вопрос теста должен принадлежать выбранной теме."
                    )
                })

            if question_count != 1:
                raise serializers.ValidationError({
                    "question_count": (
                        "Для теста с одним связанным вопросом "
                        "количество вопросов должно быть равно 1."
                    )
                })

            if not is_valid_single_choice_answer(task.correct_answer):
                raise serializers.ValidationError({
                    "task": (
                        "У вопроса должно быть минимум два заполненных "
                        "варианта ответа и один правильный вариант."
                    )
                })

        elif topic is not None and question_count is not None:
            test_tasks = Task.objects.filter(
                topic=topic,
                type="test",
            ).only("correct_answer")

            valid_question_count = sum(
                1
                for test_task in test_tasks
                if is_valid_single_choice_answer(test_task.correct_answer)
            )

            if question_count > valid_question_count:
                raise serializers.ValidationError({
                    "question_count": (
                        f"В этой теме только {valid_question_count} "
                        "корректно оформленных тестовых вопросов."
                    )
                })

        return attrs


class QuizAttemptSerializer(serializers.ModelSerializer):
    quiz_title = serializers.CharField(
        source="quiz.title",
        read_only=True,
    )

    class Meta:
        model = QuizAttempt
        fields = [
            "id",
            "quiz",
            "quiz_title",
            "question_ids",
            "answers",
            "started_at",
            "completed_at",
            "score_percent",
            "passed",
        ]
        read_only_fields = fields


class GlossaryTermSerializer(serializers.ModelSerializer):
    module_title = serializers.CharField(
        source="module.title",
        read_only=True,
        allow_null=True,
    )

    class Meta:
        model = GlossaryTerm
        fields = [
            "id",
            "term",
            "definition",
            "module",
            "module_title",
        ]
