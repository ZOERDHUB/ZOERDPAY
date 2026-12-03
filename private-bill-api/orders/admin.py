import csv

from django import forms
from django.conf import settings
from django.contrib import admin
from django.db import transaction
from django.core.exceptions import PermissionDenied
from django.http import HttpResponse
from django.utils import timezone

from .models import Order, OrderHistory, SupportedPayoutRoute


admin.site.site_header = 'ZOERDPay administration'
admin.site.site_title = 'ZOERDPay admin'
admin.site.index_title = 'Payment operations'


ADMIN_STATUS_TRANSITIONS = {
    'ZEC_CONFIRMED': ('ZEC_CONFIRMED', 'PAYOUT_PROCESSING'),
    'PAYOUT_PROCESSING': ('PAYOUT_PROCESSING', 'FIAT_SENT', 'COMPLETED'),
    'FIAT_SENT': ('FIAT_SENT', 'COMPLETED'),
    'COMPLETED': ('COMPLETED',),
}


class CSVExportAdmin(admin.ModelAdmin):
    """Superuser-only CSV download for selected admin records."""

    actions = ('export_csv',)

    @admin.action(description='Export selected records as CSV')
    def export_csv(self, request, queryset):
        if not request.user.is_active or not request.user.is_superuser:
            raise PermissionDenied
        fields = [
            field for field in self.model._meta.concrete_fields
            if field.name not in {'password', 'digest'}
        ]
        response = HttpResponse(content_type='text/csv; charset=utf-8')
        response['Content-Disposition'] = (
            f'attachment; filename="private_bill_{self.model._meta.model_name}.csv"'
        )
        response['Cache-Control'] = 'private, no-store'
        response.write('\ufeff')
        writer = csv.writer(response)
        writer.writerow([field.name for field in fields])
        for obj in queryset.iterator(chunk_size=500):
            values = []
            for field in fields:
                value = getattr(obj, field.attname)
                value = '' if value is None else str(value)
                if value.lstrip().startswith(('=', '+', '-', '@', '\t', '\r', '\n')):
                    value = "'" + value
                values.append(value)
            writer.writerow(values)
        return response

    def get_actions(self, request):
        actions = super().get_actions(request)
        if not request.user.is_superuser:
            actions.pop('export_csv', None)
        return actions


class OrderAdminForm(forms.ModelForm):
    status = forms.ChoiceField(
        choices=(),
        help_text='On this Orders record, select Completed after confirming the payout was sent. The customer tracker reflects the saved status within about five seconds. Order history entries are read-only audit records.',
    )

    class Meta:
        model = Order
        fields = '__all__'

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        current_status = self.instance.status or 'AWAITING_ZEC'
        allowed_statuses = ADMIN_STATUS_TRANSITIONS.get(current_status, (current_status,))
        self.fields['status'].choices = [
            (status, status.replace('_', ' ').title())
            for status in allowed_statuses
        ]


class OrderHistoryInline(admin.TabularInline):
    model = OrderHistory
    extra = 0
    can_delete = False
    readonly_fields = ('status', 'at', 'note')

    def has_add_permission(self, request, obj=None):
        return False


@admin.register(Order)
class OrderAdmin(CSVExportAdmin):
    form = OrderAdminForm
    ordering = ('-createdAt', '-id')
    list_display = (
        'id', 'status', 'currency', 'fiatAmount', 'zecAmount', 'expectedAmount',
        'receivedAmount', 'paymentAddress', 'transactionHash', 'confirmations', 'createdAt', 'completedAt'
    )
    list_filter = ('status', 'currency', 'source')
    search_fields = ('id', 'paymentAddress', 'transactionHash', 'recipientAccountNumber', 'recipientAccountName')
    readonly_fields = (
        'id', 'currency', 'fiatAmount', 'zecAmount', 'expectedAmount', 'receivedAmount',
        'rate', 'fee', 'recipientCountry', 'recipientBank', 'recipientAccountNumber',
        'recipientAccountName', 'paymentAddress', 'transactionHash', 'blockNumber',
        'confirmations', 'paymentDetectedAt', 'paymentConfirmedAt', 'completedAt',
        'createdAt', 'updatedAt', 'source', 'accessTokenHash',
    )
    inlines = (OrderHistoryInline,)

    def has_view_permission(self, request, obj=None):
        return bool(request.user.is_active and request.user.is_superuser)

    def has_change_permission(self, request, obj=None):
        return bool(request.user.is_active and request.user.is_superuser)

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    def save_model(self, request, obj, form, change):
        previous_status = None
        if change:
            previous_status = self.get_queryset(request).get(pk=obj.pk).status
        status_changed = previous_status is not None and previous_status != obj.status
        if status_changed:
            now = timezone.now()
            obj.updatedAt = now
            if obj.status == 'COMPLETED':
                obj.completedAt = now

        with transaction.atomic():
            super().save_model(request, obj, form, change)
            if status_changed:
                OrderHistory.objects.create(
                    order=obj,
                    status=obj.status,
                    note=f'Status changed by admin from {previous_status} to {obj.status}.',
                )


@admin.register(OrderHistory)
class OrderHistoryAdmin(CSVExportAdmin):
    list_display = ('order', 'status', 'at', 'note')
    list_filter = ('status',)
    search_fields = ('order__id', 'note')
    readonly_fields = ('order', 'status', 'at', 'note')

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


class SupportedPayoutRouteAdmin(admin.ModelAdmin):
    """Superuser controls supported countries and payout methods.

    Cash agent routing is reserved until a verified assigned-agent workflow exists.
    """
    list_display = ('country_name', 'country_code', 'currency_code', 'enabled', 'bank_transfer_enabled', 'cash_agent_enabled', 'updated_at')
    list_filter = ('enabled', 'bank_transfer_enabled', 'cash_agent_enabled')
    search_fields = ('country_name', 'country_code', 'currency_code')
    fields = ('country_name', 'country_code', 'currency_code', 'currency_symbol', 'enabled', 'bank_transfer_enabled', 'cash_agent_enabled', 'notes')
    actions = None

    def has_module_permission(self, request):
        return request.user.is_active and request.user.is_superuser

    def has_view_permission(self, request, obj=None):
        return request.user.is_active and request.user.is_superuser

    def has_add_permission(self, request):
        return request.user.is_active and request.user.is_superuser

    def has_change_permission(self, request, obj=None):
        return request.user.is_active and request.user.is_superuser

    def has_delete_permission(self, request, obj=None):
        return request.user.is_active and request.user.is_superuser

    def save_model(self, request, obj, form, change):
        obj.country_code = obj.country_code.upper().strip()
        obj.currency_code = obj.currency_code.upper().strip()
        super().save_model(request, obj, form, change)


if settings.PAYOUT_ROUTES_READY:
    admin.site.register(SupportedPayoutRoute, SupportedPayoutRouteAdmin)
