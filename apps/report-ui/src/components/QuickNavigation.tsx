import { BookOpen, LayoutDashboard, PanelLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useQuickNavigation } from '../hooks/useQuickNavigation';
import { useOptionalOperationalEvents } from '../context/OperationalEventContext';

interface QuickNavigationProps {
  openMobileSidebar: () => void;
}

export default function QuickNavigation({ openMobileSidebar }: QuickNavigationProps) {
  const { t } = useTranslation();
  const { jump, modeActive } = useQuickNavigation(openMobileSidebar);
  const op = useOptionalOperationalEvents();
  if (!op?.accessibilityModeEnabled) return null;
  const actions = [
    { target: 'sidebar' as const, icon: PanelLeft, label: t('quickNav.sidebar'), shortcut: '1' },
    { target: 'main' as const, icon: LayoutDashboard, label: t('quickNav.main'), shortcut: '2' },
    { target: 'reader' as const, icon: BookOpen, label: t('quickNav.reader'), shortcut: '3' },
  ];

  return (
    <div role="group" aria-label={t('quickNav.label')} className="flex flex-wrap items-center gap-2">
      <span className={`text-xs px-2 py-1 rounded border ${modeActive ? 'bg-primary/10 text-primary border-primary/30' : 'text-muted-foreground border-border'}`}>
        {modeActive ? t('quickNav.modeActive') : t('quickNav.activationHint')}
      </span>
      {actions.map(({ target, icon: Icon, label, shortcut }) => (
        <button
          key={target}
          type="button"
          onClick={() => jump(target)}
          aria-keyshortcuts={`Control+Shift+Space ${shortcut}`}
          className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
          title={`${label} (${t('quickNav.activationHint')}, ${shortcut})`}
        >
          <Icon className="h-4 w-4" aria-hidden />
          <span>{label}</span>
          <kbd className="hidden sm:inline rounded bg-muted px-1.5 py-0.5 text-[11px] font-mono text-muted-foreground">
            {shortcut}
          </kbd>
        </button>
      ))}
    </div>
  );
}
