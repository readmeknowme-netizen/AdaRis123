"""Безопасная загрузка и краткий разбор PCAP/PCAPNG-захватов для учебных задач."""

from __future__ import annotations

from io import BytesIO
from pathlib import Path
from typing import Any

from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from scapy.layers.inet import ICMP, IP, TCP, UDP
from scapy.layers.inet6 import IPv6, ICMPv6Unknown
from scapy.layers.l2 import ARP, Ether
from scapy.utils import PcapReader


MAX_CAPTURE_SIZE_BYTES = 16 * 1024 * 1024
MAX_CAPTURE_PACKETS = 5_000
ALLOWED_CAPTURE_EXTENSIONS = {".pcap", ".pcapng", ".cap"}


def _packet_summary(packet: Any, number: int) -> dict[str, Any]:
    """Вернуть краткие поля пакета, не включая его полезную нагрузку."""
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


class CaptureImportView(APIView):
    """Принять PCAP/PCAPNG, разобрать ограниченное число пакетов и вернуть сводку.

    Файл обрабатывается в памяти, не сохраняется и не отправляется в сеть.
    """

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
                {"detail": "Размер файла захвата не должен превышать 16 МБ."},
                status=400,
            )

        # Проверяем фактически прочитанный объём, а не только заявленный размер.
        capture_data = capture.read(MAX_CAPTURE_SIZE_BYTES + 1)
        if len(capture_data) > MAX_CAPTURE_SIZE_BYTES:
            return Response(
                {"detail": "Размер файла захвата не должен превышать 16 МБ."},
                status=400,
            )

        if not capture_data:
            return Response(
                {"detail": "Файл захвата пуст."},
                status=400,
            )

        reader = None
        packets: list[dict[str, Any]] = []

        try:
            reader = PcapReader(BytesIO(capture_data))

            for packet in reader:
                if len(packets) >= MAX_CAPTURE_PACKETS:
                    return Response(
                        {
                            "detail": (
                                "Файл содержит больше 5000 пакетов. "
                                "Ограничьте захват перед загрузкой."
                            )
                        },
                        status=400,
                    )

                packets.append(_packet_summary(packet, len(packets) + 1))

            if not packets:
                return Response(
                    {"detail": "В файле захвата нет пакетов."},
                    status=400,
                )

        except Exception:
            # Не раскрываем пользователю внутренние подробности парсера.
            return Response(
                {
                    "detail": (
                        "Не удалось прочитать файл. Проверьте, что это "
                        "корректный PCAP или PCAPNG."
                    )
                },
                status=400,
            )
        finally:
            if reader is not None:
                reader.close()

        return Response(
            {
                "packet_count": len(packets),
                "packets": packets,
            },
            status=200,
        )
