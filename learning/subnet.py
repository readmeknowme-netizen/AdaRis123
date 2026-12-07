import ipaddress


def check_subnet(
    user_ip: str,
    user_mask: int,
    user_net: str,
    user_bcast: str,
    correct_ip: str,
    correct_mask: int,
    user_hosts: int | str | None = None,
) -> dict:
    """Проверяет ответы на задание по расчёту подсети."""
    errors = []

    try:
        net = ipaddress.IPv4Network(
            f"{correct_ip}/{correct_mask}",
            strict=False,
        )

        expected_net = str(net.network_address)
        expected_bcast = str(net.broadcast_address)
        hosts_list = list(net.hosts())
        expected_hosts = len(hosts_list)
        expected_range = (
            f"{hosts_list[0]} – {hosts_list[-1]}"
            if hosts_list
            else "—"
        )

        if user_mask != correct_mask:
            errors.append(f"Маска неверна: ожидалось /{correct_mask}")

        if user_net.strip() != expected_net:
            errors.append(f"Сетевой адрес: ожидалось {expected_net}")

        if user_bcast.strip() != expected_bcast:
            errors.append(f"Broadcast: ожидалось {expected_bcast}")

        if user_hosts is None or str(user_hosts).strip() == "":
            errors.append("Введите количество доступных хостов")
        else:
            try:
                if int(user_hosts) != expected_hosts:
                    errors.append(
                        f"Количество хостов неверно: ожидалось {expected_hosts}"
                    )
            except (TypeError, ValueError):
                errors.append("Количество хостов должно быть целым числом")

        return {
            "is_correct": len(errors) == 0,
            "expected": {
                "network": expected_net,
                "broadcast": expected_bcast,
                "hosts": expected_hosts,
                "range": expected_range,
                "mask": str(net.netmask),
            },
            "errors": errors,
        }

    except Exception as e:
        return {
            "is_correct": False,
            "expected": None,
            "errors": [str(e)],
        }
