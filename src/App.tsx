import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthModal } from './components/AuthModal';
import { Footer } from './components/Footer';
import { Navbar } from './components/Navbar';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CartProvider } from './context/CartContext';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { AuthPage } from './pages/AuthPage';
import { CartPage } from './pages/CartPage';
import { CatalogPage } from './pages/CatalogPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { DeliveryDashboardPage } from './pages/dashboards/DeliveryDashboardPage';
import { PharmacistDashboardPage } from './pages/dashboards/PharmacistDashboardPage';
import { SupplierDashboardPage } from './pages/dashboards/SupplierDashboardPage';
import { WarehouseDashboardPage } from './pages/dashboards/WarehouseDashboardPage';
import { LandingPage } from './pages/LandingPage';
import { MedicineDetailPage } from './pages/MedicineDetailPage';
import { OrderTrackingPage } from './pages/OrderTrackingPage';
import { ProfilePage } from './pages/ProfilePage';

function RequireAuth({ children }: { children: React.ReactElement }) {
  const { isAuthenticated, openAuthModal } = useAuth();
  const location = useLocation();

  useEffect(() => {
    if (!isAuthenticated) {
      openAuthModal('login', `${location.pathname}${location.search}`);
    }
  }, [isAuthenticated, openAuthModal, location.pathname, location.search]);

  if (!isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  return children;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <CartProvider>
          <div className="min-h-screen flex flex-col bg-[#F6FAFB] text-slate-900 overflow-x-hidden">
            <Navbar />
            <AuthModal />
            <div className="flex-1">
              <Routes>
                <Route path="/" element={<LandingPage />} />
                <Route
                  path="/catalog"
                  element={
                    <RequireAuth>
                      <CatalogPage />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/medicines/:id"
                  element={
                    <RequireAuth>
                      <MedicineDetailPage />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/cart"
                  element={
                    <RequireAuth>
                      <CartPage />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/checkout"
                  element={
                    <RequireAuth>
                      <CheckoutPage />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/track"
                  element={
                    <RequireAuth>
                      <OrderTrackingPage />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/orders/:id"
                  element={
                    <RequireAuth>
                      <OrderTrackingPage />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/profile"
                  element={
                    <RequireAuth>
                      <ProfilePage />
                    </RequireAuth>
                  }
                />
                <Route path="/auth" element={<AuthPage />} />
                <Route
                  path="/admin"
                  element={
                    <RequireAuth>
                      <AdminDashboardPage />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/warehouse"
                  element={
                    <RequireAuth>
                      <WarehouseDashboardPage />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/pharmacist"
                  element={
                    <RequireAuth>
                      <PharmacistDashboardPage />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/supplier"
                  element={
                    <RequireAuth>
                      <SupplierDashboardPage />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/delivery"
                  element={
                    <RequireAuth>
                      <DeliveryDashboardPage />
                    </RequireAuth>
                  }
                />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </div>
            <Footer />
          </div>
        </CartProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
