import tempfile
from pathlib import Path

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from rest_framework.test import APIClient
from scapy.layers.inet import ICMP, IP
from scapy.layers.l2 import Ether
from scapy.utils import wrpcap


User = get_user_model()


class CaptureImportViewTests(TestCase):
    url = "/api/captures/import/"

    def setUp(self):
        self.client = APIClient()
        self.student = User.objects.create_user(
            username="capture-test-student",
            password="test-password-123",
            role="student",
        )
        self.client.force_authenticate(user=self.student)

    def make_pcap(self) -> bytes:
        packet = (
            Ether()
            / IP(src="192.168.1.10", dst="192.168.1.20", ttl=64)
            / ICMP(type=8, code=0)
        )

        with tempfile.TemporaryDirectory() as temp_dir:
            pcap_path = Path(temp_dir) / "lesson.pcap"
            wrpcap(str(pcap_path), [packet])
            return pcap_path.read_bytes()

    def test_imports_valid_pcap_and_returns_packet_summary(self):
        uploaded_file = SimpleUploadedFile(
            "lesson.pcap",
            self.make_pcap(),
            content_type="application/vnd.tcpdump.pcap",
        )

        response = self.client.post(
            self.url,
            {"capture": uploaded_file},
            format="multipart",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["packet_count"], 1)
        self.assertEqual(response.data["packets"][0]["source_ip"], "192.168.1.10")
        self.assertEqual(
            response.data["packets"][0]["destination_ip"],
            "192.168.1.20",
        )
        self.assertIn("ICMP", response.data["packets"][0]["protocols"])

    def test_rejects_request_without_capture_file(self):
        response = self.client.post(self.url, {}, format="multipart")

        self.assertEqual(response.status_code, 400)

    def test_rejects_unsupported_file_extension(self):
        uploaded_file = SimpleUploadedFile(
            "capture.txt",
            b"not a capture",
            content_type="text/plain",
        )

        response = self.client.post(
            self.url,
            {"capture": uploaded_file},
            format="multipart",
        )

        self.assertEqual(response.status_code, 400)

    def test_rejects_invalid_capture_content(self):
        uploaded_file = SimpleUploadedFile(
            "broken.pcap",
            b"not a valid pcap file",
            content_type="application/vnd.tcpdump.pcap",
        )

        response = self.client.post(
            self.url,
            {"capture": uploaded_file},
            format="multipart",
        )

        self.assertEqual(response.status_code, 400)

    def test_anonymous_user_cannot_import_capture(self):
        self.client.force_authenticate(user=None)

        response = self.client.post(self.url, {}, format="multipart")

        self.assertEqual(response.status_code, 401)
