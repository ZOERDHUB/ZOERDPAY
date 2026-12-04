from django.conf import settings
from unittest.mock import Mock, patch
from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient
from .models import SupportedPayoutRoute

@override_settings(PAYOUT_ROUTES_READY=True)
class PaymentRouteTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def test_seeded_country_options(self):
        response = self.client.get('/api/private-bill/options')
        self.assertEqual(response.status_code, 200)
        routes = response.data['routes']
        self.assertEqual({r['currency'] for r in routes}, {'NGN', 'GHS'})
        self.assertEqual(response.data['cashAgentAvailable'], False)
        self.assertTrue(all(r['methods'] == ['bank_transfer'] for r in routes))

    @patch('orders.views.requests.get')
    def test_disabling_currency_blocks_quotes_and_updates_options(self, get):
        route = SupportedPayoutRoute.objects.get(country_code='GH')
        route.enabled = False
        route.save()
        result = self.client.get('/api/private-bill/options')
        self.assertEqual([r['currency'] for r in result.data['routes']], ['NGN'])
        quote = self.client.post('/api/private-bill/quote', {'currency':'GHS','fiatAmount':'100.00'}, format='json')
        self.assertEqual(quote.status_code, 400)
        get.assert_not_called()

    def test_cash_agents_not_advertised_without_operational_workflow(self):
        route = SupportedPayoutRoute.objects.get(country_code='NG')
        route.cash_agent_enabled = True
        route.save()
        result = self.client.get('/api/private-bill/options')
        self.assertFalse(result.data['cashAgentAvailable'])
        self.assertEqual(result.data['routes'][0]['methods'], ['bank_transfer'])

    def test_only_superuser_can_edit_route(self):
        admin = get_user_model().objects.create_superuser(username='route-superuser', email='admin@example.test', password='random-test-password-1234')
        staff = get_user_model().objects.create_user(username='route-staff', password='random-test-password-1234', is_staff=True)
        from django.contrib.admin.sites import AdminSite
        from django.test import RequestFactory
        from .admin import SupportedPayoutRouteAdmin
        from .models import SupportedPayoutRoute
        instance = SupportedPayoutRouteAdmin(SupportedPayoutRoute, AdminSite())
        factory = RequestFactory()
        request = factory.get('/admin/orders/supportedpayoutroute/')
        request.user = staff
        self.assertFalse(instance.has_change_permission(request))
        request.user = admin
        self.assertTrue(instance.has_change_permission(request))

    @override_settings(PAYOUT_ROUTES_READY=False)
    def test_old_production_database_has_safe_fallback_until_migration(self):
        response = self.client.get('/api/private-bill/options')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['status'], 'legacy_routes_pending_admin_activation')
        self.assertEqual({r['currency'] for r in response.data['routes']}, {'NGN', 'GHS'})


class ProductionHostConfigurationTests(TestCase):
    def test_verified_api_custom_domain_allowed(self):
        self.assertIn('api.zoerdpay.com', settings.ALLOWED_HOSTS)
        self.assertIn('zoerdpay-backend-nu.vercel.app', settings.ALLOWED_HOSTS)
        self.assertNotIn('.vercel.app', settings.ALLOWED_HOSTS)
