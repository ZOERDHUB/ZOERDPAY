from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("orders", "0003_payment_tracking_fields"),
    ]

    operations = [
        migrations.AlterField(
            model_name="order",
            name="fiatAmount",
            field=models.DecimalField(decimal_places=2, max_digits=15),
        ),
        migrations.AlterField(
            model_name="order",
            name="zecAmount",
            field=models.DecimalField(decimal_places=8, max_digits=18),
        ),
        migrations.AlterField(
            model_name="order",
            name="rate",
            field=models.DecimalField(decimal_places=8, max_digits=22),
        ),
        migrations.AlterField(
            model_name="order",
            name="fee",
            field=models.DecimalField(decimal_places=2, max_digits=15),
        ),
        migrations.AddField(
            model_name="order",
            name="accessTokenHash",
            field=models.CharField(blank=True, default="", max_length=64),
        ),
    ]
