"""Загрузка, анализ и отправка учебных файлов PCAP/PCAPNG."""

from __future__ import annotations

from io import BytesIO
from pathlib import Path
from typing import Any
from uuid import uuid4

from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.db import transaction
from django.utils import timezone

from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from scapy.layers.inet import ICMP, IP, TCP, UDP
from scapy.layers.inet6 import ICMPv6Unknown, IPv6
from scapy.layers.l2 import ARP, Ether
from scapy.utils import PcapReader

from .deadlines import is_task_closed_for_student
from .models import Result
from .task_submission_views import (
    get_attempt_for_request,
    get_student_task_or_404,
)


MAX_CAPTURE_SIZE_BYTES = 16 * 1024 * 1024
MAX_CAPTURE_PACKETS = 5_000
ALLOWED_CAPTURE_EXTENSIONS = {".pcap", ".pcapng", ".cap"}

PACKET_FIELDS = {
    "number",
    "size",
    "protocols",
    "source_mac",
    "destination_mac",
    "source_ip",
    "destination_ip",
    "ttl",
    "hop_limit",
    "source_port",
    "destination_port",
    "icmp_type",
    "icmp_code",
}


def _packet_summary(packet: Any, number: int) -> dict[str, Any]:
    """Вернуть краткие сведения о пакете, не раскрывая его payload."""
    protocols: list[str] = []
    row: dict[str, Any] = {
        "number": number,
        "size": len(bytes(packet)),
        "protocols": protocols,
    }

    if Ether in packet:
        protocols.append("Ethernet")
        row["source_mac"] = packet[Ether].src
        row["destination_mac"] = packet[Ether].dst

    if ARP in packet:
        protocols.append("ARP")
        row["source_ip"] = packet[ARP].psrc
        row["destination_ip"] = packet[ARP].pdst

    if IP in packet:
        protocols.append("IPv4")
        row["source_ip"] = packet[IP].src
        row["destination_ip"] = packet[IP].dst
        row["ttl"] = int(packet[IP].ttl)

    if IPv6 in packet:
        protocols.append("IPv6")
        row["source_ip"] = packet[IPv6].src
        row["destination_ip"] = packet[IPv6].dst
        row["hop_limit"] = int(packet[IPv6].hlim)

    if TCP in packet:
        protocols.append("TCP")
        row["source_port"] = int(packet[TCP].sport)
        row["destination_port"] = int(packet[TCP].dport)

    if UDP in packet:
        protocols.append("UDP")
        row["source_port"] = int(packet[UDP].sport)
        row["destination_port"] = int(packet[UDP].dport)

    if ICMP in packet:
        protocols.append("ICMP")
        row["icmp_type"] = int(packet[ICMP].type)
        row["icmp_code"] = int(packet[ICMP].code)

    if ICMPv6Unknown in packet:
        protocols.append("ICMPv6")

    if not protocols:
        protocols.append("Other")

    return row


def _read_capture(capture_data: bytes) -> tuple[list[dict[str, Any]] | None, str]:
    """Разобрать захват с ограничением размера набора пакетов."""
    reader = None
    packets: list[dict[str, Any]] = []

    try:
        reader = PcapReader(BytesIO(capture_data))

        for packet in reader:
            if len(packets) >= MAX_CAPTURE_PACKETS:
                return None, (
                    "В захвате больше 5000 пакетов. "
                    "Уменьшите файл перед загрузкой."
                )

            packets.append(_packet_summary(packet, len(packets) + 1))

    except Exception:
        return None, "Не удалось прочитать корректный PCAP/PCAPNG-файл."

    finally:
        if reader is not None:
            reader.close()

    if not packets:
        return None, "В файле захвата нет пакетов."

    return packets, ""


def evaluate_capture(
    expected: Any,
    packets: list[dict[str, Any]],
) -> tuple[bool | None, list[str]]:
    """Сопоставить сводку захвата с эталоном из Task.correct_answer.

    Поддерживаемые поля эталона:
      packet_count: точное количество пакетов;
      required_protocols: протоколы, которые должны присутствовать;
      packets: список пакетов с полями для точного сравнения.
    """
    if not isinstance(expected, dict) or not expected:
        return None, ["Для задания не настроен эталон анализа захвата."]

    allowed_top_level = {"packet_count", "required_protocols", "packets"}
    if set(expected) - allowed_top_level:
        return None, ["В эталоне есть неподдерживаемые поля."]

    errors: list[str] = []
    criteria_count = 0

    if "packet_count" in expected:
        expected_count = expected["packet_count"]
        if not isinstance(expected_count, int) or isinstance(
            expected_count,
            bool,
        ):
            return None, ["В эталоне некорректно задано количество пакетов."]

        criteria_count += 1
        if len(packets) != expected_count:
            errors.append("Количество пакетов не совпало с эталоном.")

    if "required_protocols" in expected:
        required_protocols = expected["required_protocols"]
        if not isinstance(required_protocols, list) or not all(
            isinstance(protocol, str) for protocol in required_protocols
        ):
            return None, ["В эталоне некорректно задан список протоколов."]

        criteria_count += 1
        actual_protocols = {
            protocol
            for packet in packets
            for protocol in packet.get("protocols", [])
        }

        if not set(required_protocols).issubset(actual_protocols):
            errors.append("В захвате отсутствуют требуемые протоколы.")

    if "packets" in expected:
        expected_packets = expected["packets"]
        if not isinstance(expected_packets, list):
            return None, ["В эталоне некорректно задан список пакетов."]

        criteria_count += 1

        for index, expected_packet in enumerate(expected_packets):
            if not isinstance(expected_packet, dict) or not expected_packet:
                return None, ["В эталоне есть некорректное описание пакета."]

            if set(expected_packet) - PACKET_FIELDS:
                return None, ["В эталоне есть неподдерживаемое поле пакета."]

            if index >= len(packets):
                errors.append(f"В захвате отсутствует пакет №{index + 1}.")
                continue

            actual_packet = packets[index]

            for field, expected_value in expected_packet.items():
                if field == "protocols":
                    if (
                        not isinstance(expected_value, list)
                        or not set(expected_value).issubset(
                            set(actual_packet.get("protocols", []))
                        )
                    ):
                        errors.append(
                            f"Протоколы пакета №{index + 1} не совпали."
                        )
                elif actual_packet.get(field) != expected_value:
                    errors.append(
                        f"Поле «{field}» пакета №{index + 1} не совпало."
                    )

    if criteria_count == 0:
        return None, ["В эталоне не заданы условия проверки."]

    return not errors, errors


class CaptureImportView(APIView):
    """Разобрать PCAP/PCAPNG и вернуть сводку без сохранения файла."""

    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request):
        capture = request.FILES.get("capture")

        if capture is None:
            return Response(
                {"detail": "Прикрепите файл в поле «capture»."},
                status=400,
            )

        extension = Path(capture.name).suffix.lower()
        if extension not in ALLOWED_CAPTURE_EXTENSIONS:
            return Response(
                {
                    "detail": (
                        "Поддерживаются файлы PCAP, PCAPNG и CAP "
                        "из Wireshark или tshark."
                    )
                },
                status=400,
            )

        if capture.size > MAX_CAPTURE_SIZE_BYTES:
            return Response(
                {"detail": "Размер файла не должен превышать 16 МБ."},
                status=400,
            )

        capture_data = capture.read(MAX_CAPTURE_SIZE_BYTES + 1)
        if len(capture_data) > MAX_CAPTURE_SIZE_BYTES:
            return Response(
                {"detail": "Размер файла не должен превышать 16 МБ."},
                status=400,
            )

        if not capture_data:
            return Response({"detail": "Файл захвата пуст."}, status=400)

        packets, error = _read_capture(capture_data)
        if error:
            return Response({"detail": error}, status=400)

        return Response(
            {
                "packet_count": len(packets),
                "packets": packets,
            },
            status=200,
        )


class CaptureTaskSubmitView(APIView):
    """Сохранить захват, проверить его по эталону и записать результат."""

    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request, task_id):
        task = get_student_task_or_404(request, task_id)

        if is_task_closed_for_student(request.user, task):
            return Response(
                {"detail": "Срок сдачи задания истёк. Отправка закрыта."},
                status=403,
            )

        if task.type != "capture":
            return Response(
                {"detail": "Это не задание на анализ сетевого захвата."},
                status=400,
            )

        capture = request.FILES.get("capture")
        if capture is None:
            return Response(
                {"detail": "Прикрепите файл в поле «capture»."},
                status=400,
            )

        extension = Path(capture.name).suffix.lower()
        if extension not in ALLOWED_CAPTURE_EXTENSIONS:
            return Response(
                {"detail": "Поддерживаются файлы PCAP, PCAPNG и CAP."},
                status=400,
            )

        if capture.size > MAX_CAPTURE_SIZE_BYTES:
            return Response(
                {"detail": "Размер файла не должен превышать 16 МБ."},
                status=400,
            )

        capture_data = capture.read(MAX_CAPTURE_SIZE_BYTES + 1)
        if not capture_data or len(capture_data) > MAX_CAPTURE_SIZE_BYTES:
            return Response(
                {"detail": "Файл пуст или превышает допустимый размер."},
                status=400,
            )

        packets, error = _read_capture(capture_data)
        if error:
            return Response({"detail": error}, status=400)

        is_correct, errors = evaluate_capture(task.correct_answer, packets)
        if is_correct is None:
            return Response({"detail": errors[0]}, status=400)

        saved_path = ""

        try:
            with transaction.atomic():
                attempt, attempt_error = get_attempt_for_request(
                    request,
                    task,
                    request.data.get("attempt_id"),
                    lock=True,
                )

                if attempt_error is not None:
                    return attempt_error

                saved_path = default_storage.save(
                    (
                        f"task_captures/{request.user.id}/{task.id}/"
                        f"{uuid4().hex}{extension}"
                    ),
                    ContentFile(capture_data),
                )

                Result.objects.create(
                    user=request.user,
                    task=task,
                    user_answer={
                        "capture_path": saved_path,
                        "packet_count": len(packets),
                        "analysis_preview": packets[:20],
                    },
                    is_correct=is_correct,
                    score=task.points if is_correct else 0,
                )

                if attempt is not None:
                    attempt.completed_at = timezone.now()
                    attempt.save(update_fields=["completed_at"])

        except Exception:
            if saved_path:
                default_storage.delete(saved_path)
            raise

        return Response(
            {
                "is_correct": is_correct,
                "errors": errors,
                "explanation": task.explanation,
                "recommendation": task.recommendation,
                "capture_summary": {
                    "packet_count": len(packets),
                    "packets": packets[:20],
                },
            }
        )
