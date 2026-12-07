import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import LanguageSwitcher from '../LanguageSwitcher';
import ThemeToggle from '../ThemeToggle';
import { useLanguage } from '../../hooks/useLanguage';
import { getRouteTitle } from '../../utils/route-titles';
import {
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuHeader,
  DropdownMenuSeparator,
} from '../ui/dropdown-menu';
import { User, Settings, LogOut, Menu, Search, Shield, Volume2, VolumeX } from 'lucide-react';
import { useOptionalOperationalEvents } from '../../context/OperationalEventContext';

interface HeaderProps {
  onOpenMobileMenu: () => void;
  mobileMenuOpen: boolean;
}

export default function Header({ onOpenMobileMenu, mobileMenuOpen }: HeaderProps) {
  const { t } = useTranslation();
  const { user, signOut } = useAuth();
  const { isRTL, language } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const operationalEvents = useOptionalOperationalEvents();
  const [searchTerm, setSearchTerm] = useState('');

  // Get section title from route
  const sectionTitle = getRouteTitle(location.pathname, language as 'en' | 'ar');

  // Format current date
  const currentDate = new Intl.DateTimeFormat(language === 'ar' ? 'ar-SA' : 'en-US', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date());

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchTerm.trim();
    if (!trimmed) {
      navigate('/findings');
      return;
    }
    navigate(`/findings?q=${encodeURIComponent(trimmed)}`);
  };

  return (
    <header className="app-header-h border-b border-border bg-card flex items-center px-4 sm:px-6 shrink-0 sticky top-0 z-20">
      <div className="flex items-center justify-between gap-3 w-full min-w-0">
        {/* Start side: Mobile Menu Button + Section title + Workspace context */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label={t('shell.openNavigation')}
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-sidebar-drawer"
            className="md:hidden p-2 -ms-2 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Menu className="w-5 h-5" aria-hidden="true" />
          </button>

          <div className="flex items-center gap-2.5 min-w-0">
            <span className="text-lg sm:text-xl font-semibold text-foreground truncate">
              {sectionTitle}
            </span>
            {user && (
              <span className="hidden lg:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-muted text-muted-foreground border border-border shrink-0">
                <Shield className="w-3 h-3" aria-hidden="true" />
                <span>{t('shell.workspaceLabel')}</span>
              </span>
            )}
          </div>
        </div>

        {/* End side: Global Search, Date, Theme, Language, User dropdown */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <form onSubmit={handleGlobalSearch} className="hidden sm:flex items-center relative">
            <label htmlFor="global-dashboard-search" className="sr-only">
              {t('shell.globalSearchLabel')}
            </label>
            <Search
              className={`w-4 h-4 text-muted-foreground absolute pointer-events-none ${
                isRTL ? 'right-2.5' : 'left-2.5'
              }`}
              aria-hidden="true"
            />
            <input
              id="global-dashboard-search"
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('shell.globalSearchPlaceholder')}
              className={`h-9 w-44 lg:w-64 rounded-md border border-input bg-background text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring ${
                isRTL ? 'pr-8 pl-3' : 'pl-8 pr-3'
              }`}
            />
          </form>

          {/* Current date */}
          <div className="hidden xl:block text-xs text-muted-foreground whitespace-nowrap">
            {currentDate}
          </div>

          <ThemeToggle />

          {operationalEvents && operationalEvents.preferences.enabled && (
            <button
              type="button"
              onClick={operationalEvents.toggleMute}
              aria-pressed={operationalEvents.muted}
              aria-label={
                operationalEvents.muted
                  ? isRTL
                    ? 'إلغاء كتم الإشعارات الصوتية'
                    : 'Unmute spoken operational feedback'
                  : isRTL
                    ? 'كتم الإشعارات الصوتية'
                    : 'Mute spoken operational feedback'
              }
              title={operationalEvents.muted ? t('settings.spokenUnmuteBtn') : t('settings.spokenMuteBtn')}
              className="p-2 rounded-md border border-border bg-background hover:bg-muted text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {operationalEvents.muted ? (
                <VolumeX className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
              ) : (
                <Volume2 className="w-4 h-4 text-primary" aria-hidden="true" />
              )}
            </button>
          )}

          <LanguageSwitcher />

          {/* User avatar dropdown */}
          {user && (
            <DropdownMenu
              triggerLabel={user.email}
              trigger={
                <div className="flex items-center gap-2 cursor-pointer hover:opacity-80 transition-opacity">
                  <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center text-primary-foreground text-sm font-medium">
                    {user.email.charAt(0).toUpperCase()}
                  </div>
                </div>
              }
              align="right"
            >
              <DropdownMenuHeader>
                <div className="space-y-0.5">
                  <div className="font-medium text-foreground truncate max-w-[180px]">{user.email}</div>
                  <div className="text-xs text-muted-foreground capitalize">
                    {t('shell.roleLabel')}: {user.role}
                  </div>
                </div>
              </DropdownMenuHeader>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => navigate('/settings')}>
                <div className="flex items-center gap-2">
                  <User className="w-4 h-4" aria-hidden="true" />
                  <span>{t('auth.account')}</span>
                </div>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate('/settings')}>
                <div className="flex items-center gap-2">
                  <Settings className="w-4 h-4" aria-hidden="true" />
                  <span>{t('auth.settings')}</span>
                </div>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => signOut()}>
                <div className="flex items-center gap-2 text-destructive">
                  <LogOut className="w-4 h-4" aria-hidden="true" />
                  <span>{t('auth.logout')}</span>
                </div>
              </DropdownMenuItem>
            </DropdownMenu>
          )}
        </div>
      </div>
    </header>
  );
}
