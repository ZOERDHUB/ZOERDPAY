from decimal import Decimal

from django.db import models
from django.utils import timezone


class Order(models.Model):
    id = models.CharField(max_length=50, primary_key=True)
    currency = models.CharField(max_length=10)
    fiatAmount = models.DecimalField(max_digits=15, decimal_places=2)
    zecAmount = models.DecimalField(max_digits=18, decimal_places=8)
    expectedAmount = models.DecimalField(max_digits=18, decimal_places=8, default=Decimal('0.00000000'))
    receivedAmount = models.DecimalField(max_digits=18, decimal_places=8, default=Decimal('0.00000000'))
    rate = models.DecimalField(max_digits=22, decimal_places=8)
    fee = models.DecimalField(max_digits=15, decimal_places=2)
    recipientCountry = models.CharField(max_length=10)
    recipientBank = models.CharField(max_length=100)
    recipientAccountNumber = models.CharField(max_length=50)
    recipientAccountName = models.CharField(max_length=100)
    # Mainnet Unified Addresses are much longer than transparent addresses.
    paymentAddress = models.CharField(max_length=1024)
    transactionHash = models.CharField(max_length=255, null=True, blank=True, unique=True)
    blockNumber = models.BigIntegerField(null=True, blank=True)
    confirmations = models.PositiveIntegerField(default=0)
    paymentDetectedAt = models.DateTimeField(null=True, blank=True)
    paymentConfirmedAt = models.DateTimeField(null=True, blank=True)
    completedAt = models.DateTimeField(null=True, blank=True)
    status = models.CharField(max_length=50, default='AWAITING_ZEC')
    createdAt = models.DateTimeField(default=timezone.now)
    updatedAt = models.DateTimeField(default=timezone.now)
    source = models.CharField(max_length=20, default='backend')
    accessTokenHash = models.CharField(max_length=64, blank=True, default='')

    def __str__(self):
        return self.id

class OrderHistory(models.Model):
    order = models.ForeignKey(Order, related_name='statusHistory', on_delete=models.CASCADE)
    status = models.CharField(max_length=50)
    at = models.DateTimeField(default=timezone.now)
    note = models.CharField(max_length=255)

    class Meta:
        ordering = ['at']


class SupportedPayoutRoute(models.Model):
    """Admin-managed payout availability. Initial live quote support: NGN and GHS."""
    country_code = models.CharField(max_length=2)
    country_name = models.CharField(max_length=80)
    currency_code = models.CharField(max_length=3)
    currency_symbol = models.CharField(max_length=8, default='')
    enabled = models.BooleanField(default=False)
    bank_transfer_enabled = models.BooleanField(default=False)
    cash_agent_enabled = models.BooleanField(default=False)
    notes = models.CharField(max_length=240, blank=True, default='')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['country_code', 'currency_code'], name='unique_payout_country_currency'),
        ]
        ordering = ['country_name', 'currency_code']

    def __str__(self):
        return f'{self.country_name} ({self.currency_code})'
