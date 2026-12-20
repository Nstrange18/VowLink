import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { createBrowserRouter, RouterProvider, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { Analytics } from '@vercel/analytics/react'
import { SpeedInsights } from '@vercel/speed-insights/react'
import { Toaster } from './components/ui/sonner'
import { ConfirmDialogHost } from './components/ui/alert-dialog'

import ScrollToTop from './components/ScrollToTop'
import ProtectedRoute from './components/ProtectedRoute'
import ThemeToggle from './components/ThemeToggle'
import { ThemeControlContext } from './utils/themeControl'
import SEO from './components/SEO'
import VowLinkLoader from './components/VowLinkLoader'
import NetworkStatusBanner from './components/NetworkStatusBanner'
import { trackVisit } from './utils/visitTracker'
import { vendorMarketplaceEnabled } from './utils/features'

const InvitePage = lazy(() => import('./pages/InvitePage'))
const CheckInPage = lazy(() => import('./pages/CheckInPage'))
const CheckInStaffPage = lazy(() => import('./pages/CheckInStaffPage'))
const RsvpResponsePage = lazy(() => import('./pages/RsvpResponsePage'))
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'))
const LandingPage = lazy(() => import('./pages/LandingPage'))
const MarketingPage = lazy(() => import('./pages/MarketingPage'))
const LegalPage = lazy(() => import('./pages/LegalPage'))
const AdminResetPasswordPage = lazy(() => import('./pages/admin/AdminResetPasswordPage'))
const AdminLoginPage = lazy(() => import('./pages/admin/AdminLoginPage'))
const AdminDashboardPage = lazy(() => import('./pages/admin/AdminDashboardPage'))
const AdminInvitationsPage = lazy(() => import('./pages/admin/AdminInvitationsPage'))
const AdminNewInvitationPage = lazy(() => import('./pages/admin/AdminNewInvitationPage'))
const AdminEditInvitationPage = lazy(() => import('./pages/admin/AdminEditInvitationPage'))
const AdminRsvpsPage = lazy(() => import('./pages/admin/AdminRsvpsPage'))
const SignupPage = lazy(() => import('./pages/admin/SignupPage'))
const IdentitySignupPage = lazy(() => import('./pages/events/IdentitySignupPage'))
const EventsPage = lazy(() => import('./pages/events/EventsPage'))
const EventSetupPage = lazy(() => import('./pages/events/EventSetupPage'))
const EventManagementPage = lazy(() => import('./pages/events/EventManagementPage'))
const VendorWorkspacePage = lazy(() => import('./pages/vendors/VendorWorkspacePage'))
const VendorMarketplacePage = lazy(() => import('./pages/vendors/VendorMarketplacePage'))
const VendorReviewPage = lazy(() => import('./pages/vendors/VendorReviewPage'))
const PublicEventInvitationPage = lazy(() => import('./pages/events/PublicEventInvitationPage'))
const PublicEventRegistrationPage = lazy(() => import('./pages/events/PublicEventRegistrationPage'))
const EventCheckInScanPage = lazy(() => import('./pages/events/EventCheckInPage').then(module => ({ default: module.EventCheckInScanPage })))
const EventCheckInModePage = lazy(() => import('./pages/checkin/OrganizerCheckInPages').then(module => ({ default: module.EventCheckInModePage })))
const WeddingCheckInModePage = lazy(() => import('./pages/checkin/OrganizerCheckInPages').then(module => ({ default: module.WeddingCheckInModePage })))
const EventCheckInStaffPage = lazy(() => import('./pages/events/EventCheckInPage').then(module => ({ default: module.EventCheckInStaffPage })))
const AdminSettingsPage = lazy(() => import('./pages/admin/AdminSettingsPage'))
const AdminTemplatesPage = lazy(() => import('./pages/admin/AdminTemplatesPage'))
const AdminBillingPage = lazy(() => import('./pages/admin/AdminBillingPage'))
const AdminBulkInvitationPage = lazy(() => import('./pages/admin/AdminBulkInvitationPage'))
const AdminBulkWhatsAppPage = lazy(() => import('./pages/admin/AdminBulkWhatsAppPage'))
const AdminSeatingPage = lazy(() => import('./pages/admin/AdminSeatingPage'))
const AdminForgotPasswordPage = lazy(() => import('./pages/admin/AdminForgotPasswordPage'))
const AdminLayout = lazy(() => import('./components/AdminLayout'))
const SuperAdminDashboardPage = lazy(() => import('./pages/admin/SuperAdminDashboardPage'))
const AdminConsolePage = lazy(() => import('./pages/superadmin/AdminConsolePage'))
const NotificationsPage = lazy(() => import('./pages/superadmin/NotificationsPage'))

const APP_THEME_KEY = 'vowlink-theme'
const GUEST_THEME_PREFIX = 'vowlink_guest_theme_'

const PUBLIC_ROUTE_META = {
  '/': {
    title: 'VowLink | Digital Invitations, RSVPs and Guest Management for Every Occasion',
    description: 'Create elegant digital wedding invitations, send personalized guest links, collect RSVPs, manage WhatsApp sharing, and organize wedding details in one VowLink portal.',
  },
  '/features': {
    title: 'VowLink Features | Wedding Invitations, RSVPs and Guest Planning',
    description: 'Explore VowLink features for personalized wedding invite links, RSVP tracking, WhatsApp sharing, guest categories, seating tools, and templates.',
  },
  '/pricing': {
    title: 'VowLink Pricing | Digital Wedding Invitation Plans',
    description: 'Compare VowLink wedding invitation plans for couples, from the Classic starter invite to premium RSVP tracking, templates, guest import and export, and planning tools.',
  },
  '/templates': {
    title: 'VowLink Templates | Elegant Digital Wedding Invitation Designs',
    description: 'Browse VowLink digital wedding invitation template options for formal weddings, photo-led invite cards, custom colors, music, galleries, and guest details.',
  },
  '/privacy': {
    title: 'VowLink Privacy Policy',
    description: 'Read the VowLink Privacy Policy for digital wedding invitations, RSVP tools, guest data, WhatsApp invitations, and account information.',
  },
  '/terms': {
    title: 'VowLink Terms of Service',
    description: 'Read the VowLink Terms of Service for digital wedding invitations, RSVP tools, guest management, and WhatsApp invitation workflows.',
  },
}

const isPrivateRoute = (pathname) => (
  pathname.startsWith('/admin') ||
  pathname.startsWith('/super-admin') || pathname === '/notifications' ||
  pathname.startsWith('/signup') ||
  pathname.startsWith('/events') ||
  pathname === '/vendor' || pathname.startsWith('/vendor/') || pathname.startsWith('/vendor-review') ||
  pathname.startsWith('/rsvp-response') ||
  pathname.startsWith('/check-in/') || pathname.startsWith('/event-check-in/') ||
  pathname.startsWith('/invite/') || pathname.startsWith('/event-invite/') || pathname.startsWith('/event-register/')
)

const RouteMetadata = () => {
  const { pathname } = useLocation()
  const publicMeta = PUBLIC_ROUTE_META[pathname]
  // Vendor marketplace pages stay unindexed while the marketplace is tested locally.
  if (pathname === '/vendors' || pathname.startsWith('/vendors/')) return <SEO title="VowLink | Find event vendors" description="Find reviewed photographers, caterers, decorators, venues and more for your event." path={pathname} noindex />
  if (pathname.startsWith('/vendor-review')) return <SEO title="VowLink | Vendor review" description="VowLink vendor review." path={pathname} noindex />
  if (pathname.startsWith('/super-admin')) return <SEO title="VowLink | Super Admin" description="VowLink platform administration." path={pathname} noindex />
  if (pathname === '/vendor' || pathname.startsWith('/vendor/')) return <SEO title="VowLink | Vendor workspace" description="Your VowLink vendor workspace." path={pathname} noindex />

  if (publicMeta) {
    return <SEO {...publicMeta} path={pathname} />
  }

  if (isPrivateRoute(pathname)) {
    const eventAccountRoute = pathname === '/signup' || pathname === '/admin/login' || pathname.startsWith('/events') || pathname.startsWith('/event-invite/') || pathname.startsWith('/event-register/') || pathname.startsWith('/event-check-in/')
    return (
      <SEO
        title={pathname.startsWith('/event-invite/') ? 'VowLink | You are invited' : pathname.startsWith('/event-register/') ? 'VowLink | Register for this event' : eventAccountRoute ? 'VowLink | Your events' : 'VowLink | Private portal'}
        description={pathname.startsWith('/event-invite/') ? 'Your personal event invitation and RSVP.' : pathname.startsWith('/event-register/') ? 'Register to attend and receive your personal invitation.' : eventAccountRoute ? 'Your VowLink account and private event setup.' : 'Private VowLink wedding portal page for couples, guests, or administrators.'}
        path={pathname}
        noindex
      />
    )
  }

  return (
    <SEO
      title="VowLink"
      description="Digital wedding invitations, RSVP tracking, and guest planning tools."
      path={pathname}
      noindex
    />
  )
}

const getInviteThemeKey = (pathname) => {
  const slug = pathname.match(/^\/(?:invite|event-invite)\/([^/?#]+)/)?.[1]
  return slug ? `${GUEST_THEME_PREFIX}${slug}` : null
}

const readStoredTheme = (key) => {
  if (!key) return null
  const savedTheme = localStorage.getItem(key)
  return savedTheme === 'light' || savedTheme === 'dark' ? savedTheme : null
}

const RouteFallback = () => <VowLinkLoader />

function AppContent() {
  const location = useLocation()
  const isInviteRoute = location.pathname.startsWith('/invite/') || location.pathname.startsWith('/event-invite/')
  const activeThemeKey = isInviteRoute ? getInviteThemeKey(location.pathname) : APP_THEME_KEY
  const [theme, setTheme] = useState(() => readStoredTheme(APP_THEME_KEY) || 'dark')

  useEffect(() => {
    document.documentElement.classList.toggle('vowlink-light', theme === 'light')
    document.body.classList.toggle('vowlink-light', theme === 'light')
  }, [theme])

  useEffect(() => {
    const routeTheme = readStoredTheme(activeThemeKey)
    if (routeTheme) {
      setTheme(routeTheme)
    } else if (!isInviteRoute) {
      setTheme(readStoredTheme(APP_THEME_KEY) || 'dark')
    }
  }, [activeThemeKey, isInviteRoute])

  useEffect(() => {
    trackVisit({
      pathname: location.pathname,
      search: location.search,
    })
  }, [location.pathname, location.search])

  const setThemePreference = useCallback((nextTheme, { savePreference = true } = {}) => {
    if (nextTheme !== 'light' && nextTheme !== 'dark') return
    setTheme(nextTheme)
    if (savePreference && activeThemeKey) {
      localStorage.setItem(activeThemeKey, nextTheme)
    }
  }, [activeThemeKey])

  const toggleTheme = () => {
    setTheme((current) => {
      const nextTheme = current === 'light' ? 'dark' : 'light'
      if (activeThemeKey) {
        localStorage.setItem(activeThemeKey, nextTheme)
      }
      return nextTheme
    })
  }

  return (
    <>
      <Toaster theme={theme === 'light' ? 'light' : 'dark'} duration={4000} />
      <ConfirmDialogHost />
      {/* Event workspace pages place the theme switch in their own header. */}
      {!/^\/(events|vendor|vendors|vendor-review|notifications)(\/|$)/.test(location.pathname) && !(/^\/super-admin(\/|$)/.test(location.pathname) && location.pathname !== '/super-admin/dashboard') && <ThemeToggle theme={theme} onToggle={toggleTheme} />}
      <NetworkStatusBanner />
      {!location.pathname.startsWith('/event-invite/') && !location.pathname.startsWith('/event-register/') && !location.pathname.startsWith('/event-check-in/') && <><Analytics /><SpeedInsights /></>}
      <RouteMetadata />
      <ScrollToTop />
      <ThemeControlContext.Provider value={{ theme, toggleTheme }}>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          {/* Default route */}
          {/* Commit message route */}
          <Route path="/" element={<LandingPage />} />
          <Route path="/features" element={<MarketingPage page="features" />} />
          <Route path="/pricing" element={<MarketingPage page="pricing" />} />
          <Route path="/templates" element={<MarketingPage page="templates" />} />
          <Route path="/privacy" element={<LegalPage page="privacy" />} />
          <Route path="/terms" element={<LegalPage page="terms" />} />

        {/* Guest routes */}
        <Route path="/invite/:slug" element={<InvitePage setThemePreference={setThemePreference} />} />
        <Route path="/event-invite/:token" element={<PublicEventInvitationPage setThemePreference={setThemePreference} />} />
        <Route path="/event-register/:slug" element={<PublicEventRegistrationPage />} />
        <Route path="/event-check-in/staff" element={<EventCheckInStaffPage />} />
        <Route path="/event-check-in/:token" element={<EventCheckInScanPage />} />
        <Route path="/check-in/staff" element={<CheckInStaffPage />} />
        <Route path="/check-in/organizer" element={<ProtectedRoute><WeddingCheckInModePage /></ProtectedRoute>} />
        <Route path="/check-in/:token" element={<CheckInPage />} />
        <Route path="/rsvp-response" element={<RsvpResponsePage />} />

        {/* Auth */}
        <Route path="/admin/login" element={<AdminLoginPage />} />
        <Route path="/signup" element={<IdentitySignupPage />} />
        <Route path="/signup/wedding" element={<SignupPage />} />
        <Route path="/events" element={<EventsPage />} />
        <Route path="/events/:id/setup" element={<EventSetupPage />} />
        <Route path="/events/:id/check-in-mode" element={<EventCheckInModePage />} />
        <Route path="/events/:id" element={<EventManagementPage />} />
        <Route path="/events/:id/guests" element={<EventManagementPage view="guests" />} />
        <Route path="/events/:id/whatsapp" element={<EventManagementPage view="whatsapp" />} />
        <Route path="/events/:id/invitation" element={<EventManagementPage view="invitation" />} />
        {['plan', 'lifecycle', 'schedule', 'faq', 'gallery', 'wishes', 'seating', 'gifts', 'check-in'].map(view => <Route key={view} path={`/events/:id/${view}`} element={<EventManagementPage view={view} />} />)}
        {vendorMarketplaceEnabled && <>
          <Route path="/vendor" element={<VendorWorkspacePage />} />
          <Route path="/vendor/:tab" element={<VendorWorkspacePage />} />
          <Route path="/vendors" element={<VendorMarketplacePage />} />
          <Route path="/vendors/:slug" element={<VendorMarketplacePage />} />
          <Route path="/vendor-review" element={<VendorReviewPage />} />
        </>}
        <Route path="/admin/forgot-password" element={<AdminForgotPasswordPage />} />
        <Route path="/admin/reset-password/:token" element={<AdminResetPasswordPage />} />

        {/* Protected admin routes */}
        <Route
          path="/admin"
          element={
            <ProtectedRoute>
              <AdminLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<AdminDashboardPage />} />
          <Route path="invitations" element={<AdminInvitationsPage />} />
          <Route path="invitations/new" element={<AdminNewInvitationPage />} />
          <Route path="invitations/edit/:id" element={<AdminEditInvitationPage />} />
          <Route path="invitations/bulk" element={<AdminBulkInvitationPage />} />
          <Route path="whatsapp-bulk" element={<AdminBulkWhatsAppPage />} />
          <Route path="rsvps" element={<AdminRsvpsPage />} />
          <Route path="billing" element={<AdminBillingPage />} />
          <Route path="seating" element={<AdminSeatingPage />} />
          <Route path="settings" element={<AdminSettingsPage />} />
          <Route path="templates" element={<AdminTemplatesPage />} />
        </Route>

        {/* Super Admin control centre (Milestone 5). The server checks every request. */}
        <Route path="/super-admin" element={<AdminConsolePage />} />
        <Route path="/super-admin/:section" element={<AdminConsolePage />} />
        <Route path="/super-admin/:section/:id" element={<AdminConsolePage />} />
        <Route path="/notifications" element={<NotificationsPage />} />
        {/* Original wedding Super Admin page, kept working */}
        <Route
          path="/super-admin/dashboard"
          element={
            <ProtectedRoute adminOnly={true}>
              <SuperAdminDashboardPage />
            </ProtectedRoute>
          }
        />

        {/* Fallback */}
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
      </ThemeControlContext.Provider>
    </>
  )
}

// Data-router context supplies supported blockers for setup edits and browser Back.
// The existing route tree and URLs remain inside AppContent.
const router = createBrowserRouter([{ path: '*', element: <AppContent /> }])
function App() { return <RouterProvider router={router} /> }

export default App
