import React, { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Building2,
  ClipboardList,
  CreditCard,
  DatabaseBackup,
  FileBarChart2,
  FileText,
  Home,
  Languages,
  LogOut,
  MoreVertical,
  PanelLeftClose,
  Receipt,
  ShieldCheck,
  UserCircle2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';
import { TranslationKey } from '../i18n/translations';

interface NavItem {
  to: string;
  labelKey: TranslationKey;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', labelKey: 'navDashboard', icon: Home },
  { to: '/tenants', labelKey: 'navTenants', icon: Users },
  { to: '/billing', labelKey: 'navBilling', icon: FileText },
  { to: '/payments', labelKey: 'navPayments', icon: Receipt },
  { to: '/deposits', labelKey: 'navDeposits', icon: ShieldCheck },
  { to: '/expenses', labelKey: 'navExpenses', icon: Wallet, adminOnly: true },
  { to: '/reports', labelKey: 'navReports', icon: FileBarChart2 },
  { to: '/properties', labelKey: 'navProperties', icon: Building2, adminOnly: true },
  { to: '/users', labelKey: 'navUsers', icon: CreditCard, adminOnly: true },
  { to: '/audit', labelKey: 'navAudit', icon: ClipboardList },
  { to: '/backups', labelKey: 'navBackups', icon: DatabaseBackup, adminOnly: true },
];

export function Layout({ children }: { children: React.ReactNode }) {
  const { user, properties, selectedPropertyId, setSelectedPropertyId, logout } = useAuth();
  const { lang, toggleLang, t } = useLanguage();
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => {
    const saved = localStorage.getItem('vaara_sidebar_open');
    return saved === null ? true : saved === 'true';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const hidePropertySelector = location.pathname === '/properties';

  const visibleNav = NAV_ITEMS.filter((item) => !item.adminOnly || user?.role === 'ADMIN');

  const toggleDesktopSidebar = () => {
    setSidebarOpen((prev) => {
      const next = !prev;
      localStorage.setItem('vaara_sidebar_open', String(next));
      return next;
    });
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col lg:flex-row">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col bg-teal-950 text-white shrink-0 shadow-xl transition-all duration-200 overflow-hidden ${
          sidebarOpen ? 'lg:w-72' : 'lg:w-0'
        }`}
      >
        <div className="w-72 flex flex-col h-full">
          <div className="p-5 border-b border-teal-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-white p-1 flex items-center justify-center shadow shrink-0 overflow-hidden">
                <img src="/logo.png" alt="নিবাস (Nibash)" className="w-full h-full object-contain" />
              </div>
              <div className="min-w-0">
                <h1 className="text-xl font-bold tracking-tight leading-tight truncate">
                  {t('appName')}
                </h1>
                <p className="text-xs text-teal-200 truncate">{t('appSubtitle')}</p>
              </div>
            </div>
            <button
              onClick={toggleDesktopSidebar}
              className="p-2 rounded-xl bg-teal-900 hover:bg-teal-800 text-teal-100 transition shrink-0"
              title={lang === 'bn' ? 'সাইডবার লুকান' : 'Hide Sidebar'}
              aria-label="Hide sidebar"
            >
              <PanelLeftClose className="w-5 h-5" />
            </button>
          </div>

          <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
            {visibleNav.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-4 py-3 rounded-xl text-[15px] font-medium transition-colors ${
                      isActive
                        ? 'bg-teal-600 text-white shadow-sm'
                        : 'text-teal-100 hover:bg-teal-900 hover:text-white'
                    }`
                  }
                >
                  <Icon className="w-5 h-5 shrink-0" />
                  <span>
                    {item.labelKey === 'navBilling' && user?.role !== 'ADMIN'
                      ? lang === 'bn'
                        ? 'বিদ্যুৎ বিল'
                        : 'Electricity Bill'
                      : t(item.labelKey)}
                  </span>
                </NavLink>
              );
            })}
          </nav>

          {/* Subtle Property / Role Footer Info (Logout moved to Top Header!) */}
          <div className="p-4 border-t border-teal-800/80 bg-teal-900/40">
            <div className="text-xs text-teal-300 font-semibold">
              {user?.role === 'ADMIN' ? t('adminRole') : t('cashierRole')}
            </div>
            <div className="text-sm font-bold text-white truncate">{user?.fullName}</div>
            {user?.role === 'CASHIER' && user.assignedPropertyName && (
              <div className="mt-1.5 text-xs bg-teal-800 text-teal-100 px-2.5 py-1 rounded-lg truncate">
                {user.assignedPropertyName}
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-3 sm:px-5 py-3 shadow-xs">
          <div className="flex items-center justify-between gap-2.5 flex-wrap">
            {/* Left: 3-Dot Menu Toggle + Compact Brand (when sidebar hidden) + Property Switcher */}
            <div className="flex items-center gap-2.5 min-w-0">
              {/* Mobile 3-dot Drawer Trigger */}
              <button
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden h-11 w-11 flex items-center justify-center rounded-xl bg-slate-100 hover:bg-teal-50 border border-slate-200 text-slate-800 transition shrink-0"
                title={lang === 'bn' ? 'মেনু খুলুন' : 'Open Menu'}
                aria-label="Open menu"
              >
                <MoreVertical className="w-5 h-5" />
              </button>

              {/* Desktop 3-dot Sidebar Show/Hide Toggle */}
              <button
                onClick={toggleDesktopSidebar}
                className={`hidden lg:flex h-11 px-3 items-center gap-1.5 rounded-xl border font-bold text-sm transition shrink-0 ${
                  sidebarOpen
                    ? 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700'
                    : 'bg-teal-700 hover:bg-teal-800 border-teal-800 text-white shadow-xs'
                }`}
                title={
                  sidebarOpen
                    ? lang === 'bn'
                      ? 'মেনু লুকান'
                      : 'Hide Menu'
                    : lang === 'bn'
                      ? 'মেনু দেখান'
                      : 'Show Menu'
                }
                aria-label="Toggle sidebar menu"
              >
                <MoreVertical className="w-5 h-5" />
                {!sidebarOpen && (
                  <span>{lang === 'bn' ? 'মেনু' : 'Menu'}</span>
                )}
              </button>

              {/* Brand Icon in Top Header (Always visible on mobile & when sidebar is hidden, or cleanly beside toggle) */}
              <div
                className={`flex items-center gap-2 pr-2 border-r border-slate-200 ${
                  sidebarOpen ? 'lg:hidden' : 'lg:flex'
                }`}
              >
                <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 p-0.5 flex items-center justify-center shadow-2xs overflow-hidden shrink-0">
                  <img src="/logo.png" alt="নিবাস (Nibash)" className="w-full h-full object-contain" />
                </div>
                <span className="font-extrabold text-teal-950 text-base hidden sm:inline">
                  {t('appName')}
                </span>
              </div>

              {/* Property Selector (Admin) OR Locked Property Pill (Cashier) — hidden on Properties & Rooms page */}
              {!hidePropertySelector &&
                (user?.role === 'ADMIN' ? (
                  <div className="flex items-center gap-2 min-w-0">
                    <Building2 className="w-5 h-5 text-teal-700 hidden sm:block shrink-0" />
                    <select
                      value={selectedPropertyId}
                      onChange={(e) =>
                        setSelectedPropertyId(
                          e.target.value === 'ALL' ? 'ALL' : Number(e.target.value)
                        )
                      }
                      className="h-11 px-3 rounded-xl border-2 border-teal-200 bg-teal-50/60 text-slate-900 font-semibold text-sm sm:text-base max-w-[200px] sm:max-w-[320px]"
                    >
                      <option value="ALL">{t('allProperties')}</option>
                      {properties.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-teal-50 border border-teal-200 min-w-0">
                    <Building2 className="w-5 h-5 text-teal-700 shrink-0" />
                    <span className="font-bold text-teal-950 text-sm sm:text-base truncate max-w-[180px] sm:max-w-[300px]">
                      {user?.assignedPropertyName}
                    </span>
                  </div>
                ))}
            </div>

            {/* Right: User Badge + Language Mode Toggle + Logout Button */}
            <div className="flex items-center gap-2">
              {/* Compact User Pill (Desktop / Tablet) */}
              <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200">
                <UserCircle2 className="w-5 h-5 text-teal-700 shrink-0" />
                <div className="leading-tight">
                  <div className="text-xs font-extrabold text-slate-900 max-w-[140px] truncate">
                    {user?.fullName}
                  </div>
                  <div className="text-[10px] font-semibold text-slate-500">
                    {user?.role === 'ADMIN' ? t('adminRole') : t('cashierRole')}
                  </div>
                </div>
              </div>

              {/* Prominent 1-tap EN / বাংলা Switcher */}
              <button
                onClick={toggleLang}
                className="flex items-center gap-1.5 h-11 px-3.5 rounded-xl bg-amber-100 hover:bg-amber-200 border-2 border-amber-400 text-amber-950 font-bold text-sm transition shadow-xs"
                title="Switch Language / ভাষা পরিবর্তন করুন"
              >
                <Languages className="w-4 h-4 sm:w-5 sm:h-5 text-amber-800 shrink-0" />
                <span>{lang === 'en' ? 'বাংলা' : 'English'}</span>
              </button>

              {/* Accessible Header Logout Button */}
              <button
                onClick={handleLogout}
                className="flex items-center gap-1.5 h-11 px-3.5 rounded-xl bg-rose-50 hover:bg-rose-600 border-2 border-rose-200 hover:border-rose-600 text-rose-700 hover:text-white font-bold text-sm transition"
                title={t('logout')}
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">{t('logout')}</span>
              </button>
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 p-4 sm:p-6 pb-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Slide-Out Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] bg-teal-950 text-white h-full flex flex-col shadow-2xl">
            <div className="p-4 border-b border-teal-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white p-0.5 flex items-center justify-center overflow-hidden">
                  <img src="/logo.png" alt="নিবাস (Nibash)" className="w-full h-full object-contain" />
                </div>
                <div className="font-bold text-lg">{t('appName')}</div>
              </div>
              <button
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 rounded-lg bg-teal-900 text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {visibleNav.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    onClick={() => setMobileMenuOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-4 py-3 rounded-xl text-[15px] font-medium ${
                        isActive ? 'bg-teal-600 text-white' : 'text-teal-100 hover:bg-teal-900'
                      }`
                    }
                  >
                    <Icon className="w-5 h-5" />
                    <span>
                      {item.labelKey === 'navBilling' && user?.role !== 'ADMIN'
                        ? lang === 'bn'
                          ? 'বিদ্যুৎ বিল'
                          : 'Electricity Bill'
                        : t(item.labelKey)}
                    </span>
                  </NavLink>
                );
              })}
            </nav>
          </div>
        </div>
      )}
    </div>
  );
}
