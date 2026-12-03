from django.db import migrations, models

def seed_routes(apps, schema_editor):
    Route = apps.get_model('orders', 'SupportedPayoutRoute')
    Route.objects.get_or_create(country_code='NG', currency_code='NGN', defaults={'country_name':'Nigeria','currency_symbol':'₦','enabled':True,'bank_transfer_enabled':True})
    Route.objects.get_or_create(country_code='GH', currency_code='GHS', defaults={'country_name':'Ghana','currency_symbol':'GH₵','enabled':True,'bank_transfer_enabled':True})

class Migration(migrations.Migration):
    dependencies = [('orders', '0004_decimal_amounts_and_order_access_token')]
    operations = [
        migrations.CreateModel(
            name='SupportedPayoutRoute',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('country_code', models.CharField(max_length=2)),
                ('country_name', models.CharField(max_length=80)),
                ('currency_code', models.CharField(max_length=3)),
                ('currency_symbol', models.CharField(max_length=8, default='')),
                ('enabled', models.BooleanField(default=False)),
                ('bank_transfer_enabled', models.BooleanField(default=False)),
                ('cash_agent_enabled', models.BooleanField(default=False)),
                ('notes', models.CharField(blank=True, default='', max_length=240)),
                ('updated_at', models.DateTimeField(auto_now=True)),
            ],
            options={'ordering':['country_name','currency_code'],'constraints':[models.UniqueConstraint(fields=('country_code','currency_code'), name='unique_payout_country_currency')]},
        ),
        migrations.RunPython(seed_routes, migrations.RunPython.noop),
    ]
