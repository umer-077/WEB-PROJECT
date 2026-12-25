import React, { Suspense, lazy, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AnimatePresence, MotionConfig } from 'framer-motion';
import { CartProvider } from './components/CartContext.jsx';
import { HoneybunHomePage } from './honeybun/HomePage.jsx';
import { PageTransition } from './honeybun/Motion.jsx';

// Route-level code splitting with background idle warm-up so switching tabs never flashes a loader!
const loadPagesChunk = () => import('./honeybun/Pages.jsx');
const loadCustomerChunk = () => import('./Customer.jsx');
const HoneybunMenuPage = lazy(() => loadPagesChunk().then((m) => ({ default: m.HoneybunMenuPage })));
const HoneybunCateringPage = lazy(() => loadPagesChunk().then((m) => ({ default: m.HoneybunCateringPage })));
const HoneybunVisitPage = lazy(() => loadPagesChunk().then((m) => ({ default: m.HoneybunVisitPage })));
const HoneybunLegalPage = lazy(() => loadPagesChunk().then((m) => ({ default: m.HoneybunLegalPage })));
const HoneybunNotFoundPage = lazy(() => loadPagesChunk().then((m) => ({ default: m.HoneybunNotFoundPage })));
const CustomerApp = lazy(loadCustomerChunk);
const StaffApp = lazy(() => import('./Staff.jsx'));

function RouteLoader() {
  return (
    <div style={{ minHeight: '100vh', background: '#FBF4E8', display: 'grid', placeItems: 'center', color: '#3B2117', fontFamily: 'Schibsted Grotesk, sans-serif', fontWeight: 700 }}>
      Brewing…
    </div>
  );
}

function AnimatedRoutes() {
  const location = useLocation();
  const routeKey = location.pathname.startsWith('/ops-terminal') ? '/ops-terminal' : location.pathname;

  // Warm lazy public & table chunks right after initial paint so nav tab switches animate instantaneously
  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadPagesChunk().catch(() => {});
      loadCustomerChunk().catch(() => {});
    }, 450);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <AnimatePresence mode="sync" initial={false}>
      <PageTransition key={routeKey}>
        <Suspense fallback={<RouteLoader />}>
          <Routes location={location}>
            {/* Brew House Cafe Public Website */}
            <Route path="/" element={<HoneybunHomePage />} />
            <Route path="/menu" element={<HoneybunMenuPage />} />
            <Route path="/catering" element={<HoneybunCateringPage />} />
            <Route path="/visit" element={<HoneybunVisitPage />} />
            <Route path="/legal" element={<HoneybunLegalPage />} />

            {/* Live Unified & Direct NFC/QR Table Ordering, Reservations & Order Status */}
            <Route path="/table" element={<CustomerApp />} />
            <Route path="/order-at-table" element={<CustomerApp />} />
            <Route path="/t" element={<CustomerApp />} />
            <Route path="/t/:tableNumber" element={<CustomerApp />} />
            <Route path="/reserve" element={<Navigate to="/menu" replace />} />
            <Route path="/order/:orderId" element={<CustomerApp />} />

            {/* Private Internal POS & CRM Terminal (unlinked from customer website) */}
            <Route path="/ops-terminal/*" element={<StaffApp />} />

            {/* Custom Brew House 404 Page */}
            <Route path="*" element={<HoneybunNotFoundPage />} />
          </Routes>
        </Suspense>
      </PageTransition>
    </AnimatePresence>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="never">
      <CartProvider>
        <AnimatedRoutes />
      </CartProvider>
    </MotionConfig>
  );
}
