from drf_spectacular.utils import extend_schema_field
from decimal import Decimal

from rest_framework import serializers
from .models import Order, OrderHistory

class OrderHistorySerializer(serializers.ModelSerializer):
    class Meta:
        model = OrderHistory
        fields = ['status', 'at', 'note']

class RecipientSerializer(serializers.Serializer):
    country = serializers.ChoiceField(choices=['NG', 'GH'])
    bank = serializers.CharField(max_length=100, trim_whitespace=True)
    accountNumber = serializers.RegexField(r'^\d{8,12}$', max_length=12)
    accountName = serializers.CharField(max_length=100, trim_whitespace=True)

class OrderSerializer(serializers.ModelSerializer):
    statusHistory = OrderHistorySerializer(many=True, read_only=True)
    recipient = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = [
            'id', 'currency', 'fiatAmount', 'zecAmount', 'expectedAmount', 'receivedAmount', 'rate', 'fee',
            'recipient', 'paymentAddress', 'transactionHash', 'blockNumber', 'confirmations',
            'paymentDetectedAt', 'paymentConfirmedAt', 'completedAt', 'status', 'createdAt',
            'updatedAt', 'statusHistory', 'source'
        ]

    @extend_schema_field(RecipientSerializer)
    def get_recipient(self, obj):
        account_number = obj.recipientAccountNumber
        masked_number = f'{"•" * max(0, len(account_number) - 4)}{account_number[-4:]}'
        return {
            'country': obj.recipientCountry,
            'bank': obj.recipientBank,
            'accountNumber': masked_number,
            'accountName': obj.recipientAccountName,
        }

class QuoteRequestSerializer(serializers.Serializer):
    currency = serializers.ChoiceField(choices=['NGN', 'GHS'])
    fiatAmount = serializers.DecimalField(
        max_digits=15,
        decimal_places=2,
        min_value=Decimal('0.01'),
        max_value=Decimal('100000000'),
    )

class QuoteSerializer(serializers.Serializer):
    currency = serializers.ChoiceField(choices=['NGN', 'GHS'])
    fiatAmount = serializers.DecimalField(max_digits=15, decimal_places=2)
    zecAmount = serializers.DecimalField(max_digits=18, decimal_places=8)
    rate = serializers.DecimalField(max_digits=22, decimal_places=8)
    fee = serializers.DecimalField(max_digits=15, decimal_places=2)
    expiresAt = serializers.DateTimeField()
    source = serializers.ChoiceField(choices=['backend', 'live'])
    quoteToken = serializers.CharField(min_length=20, max_length=2048)

class CreateOrderRequestSerializer(serializers.Serializer):
    quote = QuoteSerializer()
    recipient = RecipientSerializer()

    def validate(self, attrs):
        if (attrs['recipient']['country'] == 'NG') != (attrs['quote']['currency'] == 'NGN'):
            raise serializers.ValidationError('Recipient country must match the quote currency.')
        return attrs

class PaymentStatusSerializer(serializers.Serializer):
    status = serializers.CharField()
    processed = serializers.BooleanField(required=False)
    message = serializers.CharField(required=False)
    difference = serializers.DecimalField(max_digits=18, decimal_places=8, required=False)
    expectedAmount = serializers.DecimalField(max_digits=18, decimal_places=8, min_value=0, required=False, allow_null=True)
    receivedAmount = serializers.DecimalField(max_digits=18, decimal_places=8, min_value=0, required=False, allow_null=True)
    confirmations = serializers.IntegerField(required=False, allow_null=True)
    transactionHash = serializers.CharField(required=False, allow_null=True)
