import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function Footer() {
  const { isAuthenticated, openAuthModal } = useAuth();

  return (
    <footer className="bg-[#02475B] text-white mt-16 border-t border-[#013A4B]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 text-sm">
        <div className="sm:col-span-2">
          <p className="font-display font-bold text-white text-lg tracking-tight">
            Apothecary Express
          </p>
          <p className="text-xs font-semibold text-[#FC9918] mt-1">
            Smarter Pharmaceutical Supply. Safer Medicine Delivery.
          </p>
          <p className="mt-3 text-slate-200 max-w-md leading-relaxed text-sm">
            Clinical pharmaceutical retail and supply chain platform built for atomic inventory
            accuracy, First-Expiry-First-Out batch dispatching, pharmacist prescription review, and
            temperature-monitored doorstep delivery.
          </p>
        </div>

        {isAuthenticated ? (
          <>
            <div>
              <p className="font-semibold text-white mb-3">Pharmacy Services</p>
              <ul className="space-y-2.5 text-slate-200 text-sm">
                <li>
                  <Link to="/catalog" className="hover:text-[#FC9918] transition-colors">
                    Browse Medicines
                  </Link>
                </li>
                <li>
                  <Link to="/catalog?rx=true" className="hover:text-[#FC9918] transition-colors">
                    Order with Prescription
                  </Link>
                </li>
                <li>
                  <Link to="/track" className="hover:text-[#FC9918] transition-colors">
                    Track Shipment
                  </Link>
                </li>
                <li>
                  <Link to="/cart" className="hover:text-[#FC9918] transition-colors">
                    Fulfillment Cart
                  </Link>
                </li>
              </ul>
            </div>
            <div>
              <p className="font-semibold text-white mb-3">Clinical &amp; Ops Portals</p>
              <ul className="space-y-2.5 text-slate-200 text-sm">
                <li>
                  <Link to="/profile" className="hover:text-[#FC9918] transition-colors">
                    My Account
                  </Link>
                </li>
                <li>
                  <Link to="/admin" className="hover:text-[#FC9918] transition-colors">
                    Admin Operations Console
                  </Link>
                </li>
                <li>
                  <Link to="/warehouse" className="hover:text-[#FC9918] transition-colors">
                    Warehouse &amp; Pharmacist Portals
                  </Link>
                </li>
                <li>
                  <a href="/api/openapi.json" target="_blank" rel="noreferrer" className="hover:text-[#FC9918] transition-colors">
                    OpenAPI 3.0 Specification
                  </a>
                </li>
              </ul>
            </div>
          </>
        ) : (
          <>
            <div>
              <p className="font-semibold text-white mb-3">Account Access</p>
              <ul className="space-y-2.5 text-slate-200 text-sm">
                <li>
                  <button
                    type="button"
                    onClick={() => openAuthModal('login')}
                    className="hover:text-[#FC9918] transition-colors text-left"
                  >
                    Sign In
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => openAuthModal('register')}
                    className="hover:text-[#FC9918] transition-colors text-left"
                  >
                    Create Customer Account
                  </button>
                </li>
              </ul>
            </div>
            <div>
              <p className="font-semibold text-white mb-3">Protected Access</p>
              <p className="text-slate-200 text-xs leading-relaxed">
                Sign in or create an account to access the verified Medicine Catalog, Track Order,
                Fulfillment Cart, and Account tools.
              </p>
              <a
                href="/api/openapi.json"
                target="_blank"
                rel="noreferrer"
                className="inline-block mt-3 text-xs text-slate-200 hover:text-[#FC9918] transition-colors"
              >
                OpenAPI 3.0 Specification
              </a>
            </div>
          </>
        )}
      </div>
      <div className="border-t border-white/15 py-5 px-4 sm:px-6 max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-300">
        <span>© {new Date().getFullYear()} Apothecary Express Pharmacy &amp; Supply Chain.</span>
        <span>Smarter Pharmaceutical Supply. Safer Medicine Delivery.</span>
      </div>
    </footer>
  );
}
