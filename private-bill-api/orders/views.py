import hashlib
import os
import secrets
import uuid
from urllib.parse import quote as url_quote
from datetime import timedelta
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

import requests
from django.conf import settings
from django.core import signing
from django.db import OperationalError, transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.decorators import api_view, throttle_classes
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from .models import Order, OrderHistory, SupportedPayoutRoute
from .payment import evaluate_payment_status
from .serializers import (
    CreateOrderRequestSerializer,
    OrderSerializer,
    PaymentStatusSerializer,
    QuoteRequestSerializer,
    QuoteSerializer,
)
from .wallet import WalletUnavailable, generate_payment_request, get_zpay_api_base_url

QUOTE_SALT = 'private-bill.quote.v1'
QUOTE_MAX_AGE_SECONDS = 10 * 60
FIAT_CENT = Decimal('0.01')
ZEC_SATOSHI = Decimal('0.00000001')


class QuoteThrottle(AnonRateThrottle):
    scope = 'quote'


class OrderCreateThrottle(AnonRateThrottle):
    scope = 'order_create'


class PaymentStatusUnavailable(Exception):
    pass



@api_view(['GET'])
@throttle_classes([QuoteThrottle])
def payout_options(request):
    """Publish only operational bank routes. Never advertise unfinished cash-agent support."""
    if not settings.PAYOUT_ROUTES_READY:
        return Response({
            'routes': [
                {'country': 'NG', 'countryName': 'Nigeria', 'currency': 'NGN', 'currencySymbol': '₦', 'methods': ['bank_transfer']},
                {'country': 'GH', 'countryName': 'Ghana', 'currency': 'GHS', 'currencySymbol': 'GH₵', 'methods': ['bank_transfer']},
            ],
            'cashAgentAvailable': False,
            'status': 'legacy_routes_pending_admin_activation',
        })
    routes = SupportedPayoutRoute.objects.filter(
        enabled=True, bank_transfer_enabled=True,
        currency_code__in=('NGN', 'GHS'),
    ).order_by('country_name', 'currency_code')
    return Response({
        'routes': [{
            'country': r.country_code, 'countryName': r.country_name,
            'currency': r.currency_code, 'currencySymbol': r.currency_symbol,
            'methods': ['bank_transfer'],
        } for r in routes],
        'cashAgentAvailable': False,
        'status': 'limited_manual_fiat_operations',
    })


@extend_schema(
    request=QuoteRequestSerializer,
    responses={200: QuoteSerializer},
)
@api_view(['POST'])
@throttle_classes([QuoteThrottle])
def quote(request):
    request_serializer = QuoteRequestSerializer(data=request.data)
    if not request_serializer.is_valid():
        return Response(request_serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    currency = request_serializer.validated_data['currency']
    fiat_amount = request_serializer.validated_data['fiatAmount']
    if settings.PAYOUT_ROUTES_READY and not SupportedPayoutRoute.objects.filter(enabled=True, bank_transfer_enabled=True, currency_code=currency).exists():
        return Response({'error': 'This payout currency is not currently enabled.'}, status=status.HTTP_400_BAD_REQUEST)

    try:
        rates_response = requests.get(
            'https://api.coinbase.com/v2/exchange-rates',
            params={'currency': 'ZEC'},
            headers={'Accept': 'application/json'},
            timeout=10,
        )
        rates_response.raise_for_status()
        rate = Decimal(str(rates_response.json()['data']['rates'][currency])).quantize(
            ZEC_SATOSHI,
            rounding=ROUND_HALF_UP,
        )
        if not rate.is_finite() or rate <= 0:
            raise InvalidOperation
    except (requests.RequestException, KeyError, TypeError, ValueError, InvalidOperation):
        return Response({'error': 'Live ZEC pricing is temporarily unavailable.'}, status=status.HTTP_502_BAD_GATEWAY)

    minimum_fee = Decimal('75') if currency == 'NGN' else Decimal('0.50')
    fee = max(fiat_amount * Decimal('0.0125'), minimum_fee).quantize(
        FIAT_CENT,
        rounding=ROUND_HALF_UP,
    )
    zec_amount = ((fiat_amount + fee) / rate).quantize(
        ZEC_SATOSHI,
        rounding=ROUND_HALF_UP,
    )
    if zec_amount <= 0:
        return Response(
            {'error': 'The requested amount is below the supported ZEC precision.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    expires_at = (timezone.now() + timedelta(seconds=QUOTE_MAX_AGE_SECONDS)).isoformat()
    quote_data = {
        'currency': currency,
        'fiatAmount': str(fiat_amount),
        'zecAmount': str(zec_amount),
        'rate': str(rate),
        'fee': str(fee),
        'expiresAt': expires_at,
        'source': 'backend',
    }
    quote_data['quoteToken'] = signing.dumps(quote_data, salt=QUOTE_SALT)
    return Response(QuoteSerializer(quote_data).data)

@extend_schema(
    request=CreateOrderRequestSerializer,
    responses={201: OrderSerializer},
)
@api_view(['POST'])
@throttle_classes([OrderCreateThrottle])
def create_order(request):
    request_serializer = CreateOrderRequestSerializer(data=request.data)
    if not request_serializer.is_valid():
        return Response(request_serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    quote_data = request_serializer.validated_data['quote']
    recipient_data = request_serializer.validated_data['recipient']
    if settings.PAYOUT_ROUTES_READY and not SupportedPayoutRoute.objects.filter(enabled=True, bank_transfer_enabled=True, currency_code=quote_data['currency'], country_code=recipient_data['country']).exists():
        return Response({'error': 'The requested payout route is not currently available.'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        signed_quote = signing.loads(
            quote_data['quoteToken'],
            salt=QUOTE_SALT,
            max_age=QUOTE_MAX_AGE_SECONDS,
        )
    except signing.SignatureExpired:
        return Response({'error': 'The quote has expired. Request a new quote.'}, status=status.HTTP_400_BAD_REQUEST)
    except signing.BadSignature:
        return Response({'error': 'The quote is invalid. Request a new quote.'}, status=status.HTTP_400_BAD_REQUEST)

    try:
        quote_matches = (
            signed_quote['currency'] == quote_data['currency']
            and all(
                Decimal(str(signed_quote[field])) == quote_data[field]
                for field in ('fiatAmount', 'zecAmount', 'rate', 'fee')
            )
            and signed_quote['source'] == 'backend'
            and quote_data['source'] == signed_quote['source']
        )
    except (KeyError, InvalidOperation, TypeError):
        quote_matches = False
    signed_expiry = parse_datetime(str(signed_quote.get('expiresAt', '')))
    if not quote_matches or signed_expiry is None or signed_expiry <= timezone.now():
        return Response({'error': 'The quote is invalid or expired. Request a new quote.'}, status=status.HTTP_400_BAD_REQUEST)

    reference = f"PB-{uuid.uuid4().hex.upper()}"
    try:
        payment_request = generate_payment_request(reference, quote_data.get('zecAmount'))
    except WalletUnavailable:
        # Never create an order with a fake or transparent fallback address.
        return Response(
            {'error': 'Shielded Zcash address allocation is temporarily unavailable. Retry this order.'},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    
    access_token = secrets.token_urlsafe(32)
    try:
        with transaction.atomic():
            order = Order.objects.create(
                id=payment_request['id'],
                currency=quote_data.get('currency'),
                fiatAmount=quote_data.get('fiatAmount'),
                zecAmount=quote_data.get('zecAmount'),
                expectedAmount=Decimal(str(quote_data.get('zecAmount', 0))),
                receivedAmount=Decimal('0.00000000'),
                rate=quote_data.get('rate'),
                fee=quote_data.get('fee'),
                recipientCountry=recipient_data.get('country'),
                recipientBank=recipient_data.get('bank'),
                recipientAccountNumber=recipient_data.get('accountNumber'),
                recipientAccountName=recipient_data.get('accountName'),
                paymentAddress=payment_request['address'],
                status='AWAITING_ZEC',
                source='zpay',
                accessTokenHash=hashlib.sha256(access_token.encode('utf-8')).hexdigest(),
            )

            OrderHistory.objects.create(
                order=order,
                status='AWAITING_ZEC',
                note='Order created; waiting for ZEC payment.'
            )
    except OperationalError:
        return Response(
            {'error': 'Order storage is unavailable. Configure the backend database before creating orders.'},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    except (KeyError, TypeError, ValueError, InvalidOperation):
        return Response({'error': 'ZPay returned an incomplete payment request.'}, status=status.HTTP_502_BAD_GATEWAY)
    
    serializer = OrderSerializer(order)
    response_data = dict(serializer.data)
    response_data['accessToken'] = access_token
    return Response(response_data, status=status.HTTP_201_CREATED)


def has_order_access(request, order):
    if not order.accessTokenHash:
        # Older orders use an unguessable ZPay UUID as their tracking capability.
        try:
            return uuid.UUID(order.id).version == 4
        except (ValueError, AttributeError):
            return False

    authorization = request.headers.get('Authorization', '')
    scheme, _, token = authorization.partition(' ')
    if scheme.lower() != 'bearer' or not token:
        return False
    supplied_hash = hashlib.sha256(token.encode('utf-8')).hexdigest()
    return secrets.compare_digest(order.accessTokenHash, supplied_hash)


def refresh_zpay_order(order):
    if order.source != 'zpay' or order.status not in ('AWAITING_ZEC', 'ZEC_DETECTED', 'CONFIRMING', 'UNDERPAID', 'OVERPAID'):
        return order
    api_key = os.environ.get('ZPAY_API_KEY', '')
    try:
        api_base = get_zpay_api_base_url()
    except WalletUnavailable as exc:
        raise PaymentStatusUnavailable from exc
    if not api_key:
        raise PaymentStatusUnavailable('ZPay credentials are not configured.')
    try:
        upstream = requests.get(
            f"{api_base}/api/v1/payment-requests/{url_quote(order.id, safe='')}/",
            headers={'Authorization': f'Bearer {api_key}', 'Accept': 'application/json'},
            timeout=15,
        )
        upstream.raise_for_status()
        payment_request = upstream.json()
        if not isinstance(payment_request, dict):
            raise PaymentStatusUnavailable('ZPay returned an invalid payment status.')
        if payment_request.get('id') != order.id or payment_request.get('address') != order.paymentAddress:
            raise PaymentStatusUnavailable('ZPay returned a payment status for a different request.')
        expected = order.expectedAmount or Decimal(str(order.zecAmount))
        received = Decimal(str(payment_request.get('received_zatoshis', '0'))) / Decimal('100000000')
        if not received.is_finite() or received < 0:
            raise PaymentStatusUnavailable('ZPay returned an invalid received amount.')
    except (requests.RequestException, ValueError, TypeError, InvalidOperation) as exc:
        raise PaymentStatusUnavailable from exc

    evaluation = evaluate_payment_status(expected, received)
    funding_status = str(payment_request.get('funding_status', '')).lower()
    paid = funding_status in ('paid', 'fully_paid', 'overpaid') or str(payment_request.get('status', '')).lower() == 'completed'
    now = timezone.now()
    previous_status = order.status
    previous_received = order.receivedAmount
    order.receivedAmount = received
    order.updatedAt = now
    if evaluation['status'] == 'OVERPAID':
        order.status = 'OVERPAID'
    elif evaluation['status'] == 'UNDERPAID':
        order.status = 'UNDERPAID' if paid else ('ZEC_DETECTED' if received > 0 else 'AWAITING_ZEC')
    elif evaluation['status'] == 'ZEC_CONFIRMED':
        # The configured absolute tolerance is authoritative. ZPay may still
        # label a payment partially_paid/underpaid while the amount is within
        # our accepted slippage, so requiring its exact funding label here
        # would leave a valid payment at ZEC_DETECTED indefinitely.
        order.status = 'PAYOUT_PROCESSING'
        order.confirmations = max(1, order.confirmations)
        order.paymentDetectedAt = order.paymentDetectedAt or now
        order.paymentConfirmedAt = order.paymentConfirmedAt or now
    else:
        order.status = 'ZEC_DETECTED' if received > 0 else 'AWAITING_ZEC'

    if previous_status != order.status:
        order.save()
        if order.status == 'PAYOUT_PROCESSING':
            OrderHistory.objects.create(order=order, status='ZEC_CONFIRMED', at=now, note=f'ZPay confirmed {received} ZEC within allowed slippage.')
        OrderHistory.objects.create(order=order, status=order.status, at=now, note=(
            'Payout processing started after ZEC confirmation.' if order.status == 'PAYOUT_PROCESSING'
            else f'ZPay payment status updated: {order.status.replace("_", " ").lower()}.'
        ))
    elif previous_received != received:
        order.save(update_fields=['receivedAmount', 'updatedAt'])
    return order

@extend_schema(responses={200: OrderSerializer})
@api_view(['GET'])
def get_order(request, orderId):
    try:
        order = Order.objects.get(id=orderId)
    except Order.DoesNotExist:
        return Response({'error': 'Order not found'}, status=status.HTTP_404_NOT_FOUND)

    if not has_order_access(request, order):
        return Response({'error': 'Order not found'}, status=status.HTTP_404_NOT_FOUND)
    try:
        order = refresh_zpay_order(order)
    except PaymentStatusUnavailable:
        return Response(
            {'error': 'Payment status could not be verified right now. Please try again.'},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    serializer = OrderSerializer(order)
    return Response(serializer.data)

@extend_schema(request=None, responses={200: OrderSerializer})
@api_view(['POST'])
def cancel_order(request, orderId):
    try:
        order = Order.objects.get(id=orderId)
    except Order.DoesNotExist:
        return Response({'error': 'Order not found'}, status=status.HTTP_404_NOT_FOUND)

    if not has_order_access(request, order):
        return Response({'error': 'Order not found'}, status=status.HTTP_404_NOT_FOUND)
    if order.source == 'zpay':
        return Response(
            {'error': 'This payment request cannot be cancelled through the current ZPay integration.'},
            status=status.HTTP_409_CONFLICT,
        )
    if order.status != 'AWAITING_ZEC' or (order.receivedAmount or Decimal('0')) > 0:
        return Response(
            {'error': 'Order cannot be cancelled after payment has been detected.'},
            status=status.HTTP_409_CONFLICT,
        )

    with transaction.atomic():
        order = Order.objects.select_for_update().get(id=orderId)
        if order.status != 'AWAITING_ZEC' or (order.receivedAmount or Decimal('0')) > 0:
            return Response(
                {'error': 'Order cannot be cancelled after payment has been detected.'},
                status=status.HTTP_409_CONFLICT,
            )
        order.status = 'CANCELLED'
        order.updatedAt = timezone.now()
        order.save(update_fields=['status', 'updatedAt'])
        OrderHistory.objects.create(order=order, status='CANCELLED', note='Cancelled by customer.')

    serializer = OrderSerializer(order)
    return Response(serializer.data)

@extend_schema(responses={200: PaymentStatusSerializer})
@api_view(['GET'])
def check_payment(request, orderId):
    try:
        order = Order.objects.get(id=orderId)
    except Order.DoesNotExist:
        return Response({'error': 'Order not found'}, status=status.HTTP_404_NOT_FOUND)

    if not has_order_access(request, order):
        return Response({'error': 'Order not found'}, status=status.HTTP_404_NOT_FOUND)

    try:
        order = refresh_zpay_order(order)
    except PaymentStatusUnavailable:
        return Response(
            {'error': 'Payment status could not be verified right now. Please try again.'},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    return Response({
        'status': order.status,
        'expectedAmount': str(order.expectedAmount or order.zecAmount),
        'receivedAmount': str(order.receivedAmount or 0),
        'confirmations': order.confirmations,
        'transactionHash': order.transactionHash,
    })
