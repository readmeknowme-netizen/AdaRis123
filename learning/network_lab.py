"""Утилиты для учебных заданий по анализу сетевых пакетов.

Пакеты создаются локально и не отправляются в сеть. Файлы захвата
читаются ограниченно по размеру и количеству пакетов.
"""

from __future__ import annotations

import ipaddress
import re
from pathlib import Path
from typing import Any

from scapy.layers.inet import ICMP, IP
from scapy.layers.l2 import Ether
from scapy.packet import Packet
from scapy.utils import PcapReader, wrpcap


MAX_CAPTURE_SIZE_BYTES = 16 * 1024 * 1024
MAX_CAPTURE_PACKETS = 5_000
MAX_PACKET_SIZE_BYTES = 65_535
MAC_ADDRESS_PATTERN = re.compile(r"^(?:[0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}$")


class NetworkLabError(ValueError):
    """Ошибка параметров учебного сетевого задания."""


def _validate_mac_address(value: str, field_name: str) -> str:
    if not isinstance(value, str) or not MAC_ADDRESS_PATTERN.fullmatch(value):
        raise NetworkLabError(
            f"{field_name} должен быть MAC-адресом в формате "
            "AA:BB:CC:DD:EE:FF."
        )
    return value.lower()


def _validate_ipv4_address(value: str, field_name: str) -> str:
    try:
        address = ipaddress.ip_address(value)
    except ValueError as exc:
        raise NetworkLabError(f"{field_name} должен быть корректным IPv4-адресом.") from exc

    if not isinstance(address, ipaddress.IPv4Address):
        raise NetworkLabError(f"{field_name} должен быть IPv4-адресом.")

    return str(address)


def build_icmp_packet(
    *,
    source_ip: str,
    destination_ip: str,
    source_mac: str = "02:00:00:00:00:01",
    destination_mac: str = "02:00:00:00:00:02",
    ttl: int = 64,
    identifier: int = 1,
    sequence: int = 1,
    payload: bytes = b"Educational ICMP packet",
) -> bytes:
    """Создать Ethernet/IPv4/ICMP Echo Request и вернуть его байты.

    Функция не отправляет пакет. Возвращённые байты можно использовать
    в учебном упражнении или сохранить в pcap-файл.
    """
    source_ip = _validate_ipv4_address(source_ip, "source_ip")
    destination_ip = _validate_ipv4_address(destination_ip, "destination_ip")
    source_mac = _validate_mac_address(source_mac, "source_mac")
    destination_mac = _validate_mac_address(destination_mac, "destination_mac")

    if not isinstance(ttl, int) or isinstance(ttl, bool) or not 1 <= ttl <= 255:
        raise NetworkLabError("ttl должен быть целым числом от 1 до 255.")

    for name, value in (("identifier", identifier), ("sequence", sequence)):
        if not isinstance(value, int) or isinstance(value, bool) or not 0 <= value <= 65535:
            raise NetworkLabError(f"{name} должен быть целым числом от 0 до 65535.")

    if not isinstance(payload, bytes):
        raise NetworkLabError("payload должен иметь тип bytes.")

    packet = (
        Ether(src=source_mac, dst=destination_mac)
        / IP(src=source_ip, dst=destination_ip, ttl=ttl)
        / ICMP(type=8, code=0, id=identifier, seq=sequence)
        / payload
    )
    packet_bytes = bytes(packet)

    if len(packet_bytes) > MAX_PACKET_SIZE_BYTES:
        raise NetworkLabError("Размер пакета превышает допустимый предел.")

    return packet_bytes


def validate_icmp_packet(packet_data: bytes) -> dict[str, Any]:
    """Проверить учебный Ethernet/IPv4/ICMP-пакет и вернуть его сводку."""
    if not isinstance(packet_data, bytes):
        raise NetworkLabError("Данные пакета должны иметь тип bytes.")

    if not packet_data:
        raise NetworkLabError("Данные пакета пусты.")

    if len(packet_data) > MAX_PACKET_SIZE_BYTES:
        raise NetworkLabError("Размер пакета превышает допустимый предел.")

    try:
        packet = Ether(packet_data)
    except Exception as exc:
        raise NetworkLabError("Не удалось разобрать Ethernet-пакет.") from exc

    if IP not in packet:
        raise NetworkLabError("В пакете отсутствует IPv4-заголовок.")

    if ICMP not in packet:
        raise NetworkLabError("В пакете отсутствует ICMP-заголовок.")

    ip_layer = packet[IP]
    icmp_layer = packet[ICMP]

    return {
        "valid": True,
        "ethernet": {
            "source_mac": packet.src,
            "destination_mac": packet.dst,
        },
        "ipv4": {
            "source_ip": ip_layer.src,
            "destination_ip": ip_layer.dst,
            "ttl": int(ip_layer.ttl),
            "protocol": int(ip_layer.proto),
        },
        "icmp": {
            "type": int(icmp_layer.type),
            "code": int(icmp_layer.code),
            "identifier": int(icmp_layer.id),
            "sequence": int(icmp_layer.seq),
        },
        "packet_size": len(packet_data),
    }


def write_packet_to_pcap(packet_data: bytes, destination: str | Path) -> Path:
    """Сохранить один пакет в pcap-файл без передачи его в сеть."""
    validate_icmp_packet(packet_data)

    path = Path(destination)
    path.parent.mkdir(parents=True, exist_ok=True)

    packet: Packet = Ether(packet_data)
    try:
        wrpcap(str(path), [packet])
    except OSError as exc:
        raise NetworkLabError("Не удалось записать pcap-файл.") from exc

    return path


def import_capture(
    source: str | Path,
    *,
    max_packets: int = MAX_CAPTURE_PACKETS,
) -> dict[str, Any]:
    """Прочитать pcap-файл и вернуть ограниченную сводку пакетов.

    Ограничения защищают приложение от чрезмерно больших файлов и
    случайной загрузки захвата с неограниченным количеством пакетов.
    """
    path = Path(source)

    if not path.is_file():
        raise NetworkLabError("Файл захвата не найден.")

    if path.stat().st_size > MAX_CAPTURE_SIZE_BYTES:
        raise NetworkLabError(
            f"Размер файла захвата превышает "
            f"{MAX_CAPTURE_SIZE_BYTES // (1024 * 1024)} МБ."
        )

    if not isinstance(max_packets, int) or isinstance(max_packets, bool):
        raise NetworkLabError("max_packets должен быть целым числом.")

    if not 1 <= max_packets <= MAX_CAPTURE_PACKETS:
        raise NetworkLabError(
            f"max_packets должен быть от 1 до {MAX_CAPTURE_PACKETS}."
        )

    packets: list[dict[str, Any]] = []
    truncated = False

    try:
        reader = PcapReader(str(path))
    except Exception as exc:
        raise NetworkLabError("Не удалось открыть файл захвата.") from exc

    try:
        for packet in reader:
            if len(packets) >= max_packets:
                truncated = True
                break

            row: dict[str, Any] = {
                "number": len(packets) + 1,
                "size": len(bytes(packet)),
                "protocols": [],
            }

            if Ether in packet:
                row["source_mac"] = packet[Ether].src
                row["destination_mac"] = packet[Ether].dst
                row["protocols"].append("Ethernet")

            if IP in packet:
                row["source_ip"] = packet[IP].src
                row["destination_ip"] = packet[IP].dst
                row["ttl"] = int(packet[IP].ttl)
                row["protocols"].append("IPv4")

            if ICMP in packet:
                row["icmp_type"] = int(packet[ICMP].type)
                row["icmp_code"] = int(packet[ICMP].code)
                row["protocols"].append("ICMP")

            packets.append(row)
    except Exception as exc:
        raise NetworkLabError("Ошибка при чтении содержимого файла захвата.") from exc
    finally:
        reader.close()

    return {
        "filename": path.name,
        "packet_count": len(packets),
        "truncated": truncated,
        "packets": packets,
    }
