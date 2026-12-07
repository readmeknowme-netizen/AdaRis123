from uuid import uuid4

from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from PIL import Image, UnidentifiedImageError
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView


ALLOWED_FORMATS = {
    "JPEG": ".jpg",
    "PNG": ".png",
    "GIF": ".gif",
    "WEBP": ".webp",
}

MAX_IMAGE_SIZE = 5 * 1024 * 1024


class TopicImageUploadView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request):
        if request.user.role not in ("teacher", "admin"):
            return Response(
                {
                    "detail": (
                        "Загружать изображения могут только преподаватель "
                        "или администратор."
                    )
                },
                status=403,
            )

        image = request.FILES.get("image")

        if image is None:
            return Response(
                {"detail": "Выберите файл изображения."},
                status=400,
            )

        if image.size > MAX_IMAGE_SIZE:
            return Response(
                {"detail": "Размер изображения не должен превышать 5 МБ."},
                status=400,
            )

        try:
            opened_image = Image.open(image)
            opened_image.verify()
            image_format = opened_image.format
        except (UnidentifiedImageError, OSError):
            return Response(
                {"detail": "Файл не является корректным изображением."},
                status=400,
            )

        extension = ALLOWED_FORMATS.get(image_format)

        if extension is None:
            return Response(
                {
                    "detail": (
                        "Поддерживаются только изображения JPEG, PNG, "
                        "GIF и WEBP."
                    )
                },
                status=400,
            )

        image.seek(0)

        saved_path = default_storage.save(
            f"topic_images/{uuid4().hex}{extension}",
            ContentFile(image.read()),
        )

        return Response(
            {"url": request.build_absolute_uri(default_storage.url(saved_path))},
            status=201,
        )
