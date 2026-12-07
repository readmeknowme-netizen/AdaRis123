import math


MAX_SCHEME_NODES = 100
MAX_SCHEME_EDGES = 500
CANVAS_WIDTH = 800
CANVAS_HEIGHT = 480


def _validate_nodes(scheme_data):
    if not isinstance(scheme_data, dict):
        raise ValueError("Данные схемы должны быть объектом.")

    nodes = scheme_data.get("nodes")

    if not isinstance(nodes, list) or not 2 <= len(nodes) <= MAX_SCHEME_NODES:
        raise ValueError(
            f"В схеме должно быть от 2 до {MAX_SCHEME_NODES} узлов."
        )

    node_ids = set()

    for index, node in enumerate(nodes, start=1):
        if not isinstance(node, dict):
            raise ValueError(f"Узел №{index} должен быть объектом.")

        node_id = node.get("id")
        label = node.get("label")
        x = node.get("x")
        y = node.get("y")

        if (
            not isinstance(node_id, str)
            or not node_id.strip()
            or len(node_id) > 100
        ):
            raise ValueError(
                f"Узел №{index} должен иметь непустой id длиной "
                "не более 100 символов."
            )

        if node_id in node_ids:
            raise ValueError(f"Идентификатор узла «{node_id}» повторяется.")

        if (
            not isinstance(label, str)
            or not label.strip()
            or len(label) > 200
        ):
            raise ValueError(
                f"Узел «{node_id}» должен иметь непустую подпись "
                "длиной не более 200 символов."
            )

        if (
            isinstance(x, bool)
            or not isinstance(x, (int, float))
            or not math.isfinite(x)
        ):
            raise ValueError(
                f"Координата x узла «{node_id}» должна быть конечным числом."
            )

        if (
            isinstance(y, bool)
            or not isinstance(y, (int, float))
            or not math.isfinite(y)
        ):
            raise ValueError(
                f"Координата y узла «{node_id}» должна быть конечным числом."
            )

        if not 0 <= x <= CANVAS_WIDTH or not 0 <= y <= CANVAS_HEIGHT:
            raise ValueError(
                f"Координаты узла «{node_id}» должны находиться "
                f"в пределах схемы {CANVAS_WIDTH} × {CANVAS_HEIGHT}."
            )

        node_ids.add(node_id)

    return node_ids


def _normalize_edges(edges, node_ids, field_name, *, allow_empty=False):
    if not isinstance(edges, list):
        raise ValueError(f"Поле {field_name} должно быть списком.")

    if not allow_empty and not edges:
        raise ValueError(
            f"Поле {field_name} должно содержать хотя бы одно соединение."
        )

    if len(edges) > MAX_SCHEME_EDGES:
        raise ValueError(
            f"В поле {field_name} допускается не более "
            f"{MAX_SCHEME_EDGES} соединений."
        )

    normalized = set()

    for index, edge in enumerate(edges, start=1):
        if not isinstance(edge, dict):
            raise ValueError(
                f"Соединение №{index} в поле {field_name} должно быть объектом."
            )

        source = edge.get("from")
        target = edge.get("to")

        if not isinstance(source, str) or not isinstance(target, str):
            raise ValueError(
                f"Соединение №{index} в поле {field_name} "
                "должно содержать строковые поля from и to."
            )

        if source not in node_ids or target not in node_ids:
            raise ValueError(
                f"Соединение №{index} в поле {field_name} "
                "ссылается на неизвестный узел."
            )

        if source == target:
            raise ValueError(
                f"Соединение №{index} в поле {field_name} "
                "не может связывать узел с самим собой."
            )

        normalized_edge = tuple(sorted((source, target)))

        if normalized_edge in normalized:
            raise ValueError(
                f"Поле {field_name} содержит повторяющиеся соединения."
            )

        normalized.add(normalized_edge)

    return normalized


def validate_scheme_definition(scheme_data, correct_answer):
    """Проверяет схему и эталон при создании или изменении задания."""
    node_ids = _validate_nodes(scheme_data)

    if not isinstance(correct_answer, dict):
        raise ValueError("Эталон схемы должен быть объектом.")

    _normalize_edges(
        correct_answer.get("edges"),
        node_ids,
        "correct_answer.edges",
    )


def check_scheme_answer(task, answer):
    """Сравнивает ответ студента с эталонными соединениями задания."""
    if not isinstance(answer, dict):
        raise ValueError("Ответ должен быть объектом.")

    node_ids = _validate_nodes(task.scheme_data)

    if not isinstance(task.correct_answer, dict):
        raise ValueError("Эталон схемы настроен некорректно.")

    expected_edges = _normalize_edges(
        task.correct_answer.get("edges"),
        node_ids,
        "correct_answer.edges",
    )

    submitted_edges = answer.get("edges")

    if not isinstance(submitted_edges, list):
        raise ValueError("Ответ должен содержать список edges.")

    if not submitted_edges:
        return False, ["Добавьте хотя бы одно соединение на схему."]

    actual_edges = _normalize_edges(
        submitted_edges,
        node_ids,
        "answer.edges",
        allow_empty=True,
    )

    if actual_edges == expected_edges:
        return True, []

    return False, ["Соединения на схеме не совпадают с эталоном."]
