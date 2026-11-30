import os

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = "Create the approved initial super admin without changing an existing account."

    def handle(self, *args, **options):
        User = get_user_model()
        username = "ZOERDHUB"
        email = "zoerdhub@gmail.com"
        password = os.environ.get("SUPER_ADMIN_PASSWORD")

        if not password:
            raise CommandError("SUPER_ADMIN_PASSWORD must be set in the environment before creating the super admin.")

        user_model = get_user_model()
        try:
            user = user_model.objects.get(username=username)
        except user_model.DoesNotExist:
            user = user_model.objects.create_superuser(
                username=username,
                email=email,
                password=password,
            )
            self.stdout.write(self.style.SUCCESS(f"Created super admin '{username}'"))
            return

        if not user.is_active or not user.is_staff or not user.is_superuser:
            raise CommandError(
                f"'{username}' already exists but is not an active super admin. "
                "Resolve the account manually; this command will not promote or overwrite it."
            )

        self.stdout.write(self.style.SUCCESS(
            f"Super admin '{username}' already exists; existing credentials and identity were left unchanged."
        ))
