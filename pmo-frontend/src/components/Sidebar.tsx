// src/components/Sidebar.tsx

import { useState, useEffect } from 'react';
import {
  LayoutDashboard,
  Map as MapIcon,
  ClipboardList,
  LogOut,
  Menu as MenuIcon,
  User as UserIcon,
  Sparkles,
  Home,
  ChevronDown,
  CircleDollarSign,
  Building,
  CircleHelp,
  HandHelping,
  MessageSquare,
} from 'lucide-react';
import { useAppNavigation } from '../hooks/navigation/useAppNavigation';
import { SCREENS, RouteName } from '../routes/routeNames';
import { useAuth } from '../context/AuthContext';
import { obterUrlAssinadaAvatar } from '../services/profileService';
import { cn } from '../utils/cn';
import PropertySelectorModal from './Common/PropertySelectorModal';
import { abrirGuia, temGuia } from './Common/passosDoGuia';
import { useTranslation } from 'react-i18next';
import { LanguageSwitcher } from './LanguageSwitcher';
import { emailVisivel } from '../utils/emailTecnico';

interface SidebarProps {
  mobileOpen?: boolean;
  onClose?: () => void;
  user: any;
  logout: () => void;
}

/** Itens que o guia do painel apresenta (ver Common/passosDoGuia.ts). */
const ALVO_NO_GUIA: Partial<Record<RouteName, string>> = {
  [SCREENS.NOTEBOOK]: 'menu-caderno',
  [SCREENS.FINANCEIRO]: 'menu-financeiro',
  [SCREENS.MAP]: 'menu-mapa',
  [SCREENS.PROPERTY_PROFILE]: 'menu-propriedade',
  [SCREENS.PROFILE]: 'menu-perfil',
  [SCREENS.MURAL]: 'menu-mural',
  [SCREENS.COOP_ORGANIZACOES]: 'menu-cooperativa',
};

const Sidebar = ({ mobileOpen = false, onClose, user, logout }: SidebarProps) => {
  const { navigateTo, goToLogin, currentPath } = useAppNavigation();
  const { profile, isAdmin, isLoadingRole, currentPropriedade, allPropriedades } = useAuth();
  const [modalOpen, setModalOpen] = useState(false);
  const [avatarSrc, setAvatarSrc] = useState<string | null>(null);
  const { t } = useTranslation('common');

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && mobileOpen && onClose) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileOpen, onClose]);

  useEffect(() => {
    let active = true;
    setAvatarSrc(null);
    obterUrlAssinadaAvatar(profile?.avatar_url).then(src => {
      if (active) setAvatarSrc(src);
    });
    return () => {
      active = false;
    };
  }, [profile?.avatar_url]);

  const email = emailVisivel(user?.email);

  const getDisplayName = () => {
    if (profile?.nome) {
      const parts = profile.nome.trim().split(/\s+/);
      if (parts.length === 1) return parts[0];
      return `${parts[0]} ${parts[parts.length - 1]}`;
    }
    return email.split('@')[0] || 'Produtor';
  };

  const displayName = getDisplayName();

  const hasPmoAtivo = !!profile?.pmo_ativo_id;
  const isConventionalOnly = currentPropriedade?.modalidade_predominante === 'CONVENCIONAL' && !currentPropriedade?.tem_producao_paralela;

  const shouldShowPmo = isAdmin || (hasPmoAtivo && !isConventionalOnly);
  const shouldShowMap = isAdmin || !isConventionalOnly;

  const appName = import.meta.env.VITE_APP_NAME || 'Manejo Org';
  const appInitials = appName.split(' ').map((n: string) => n[0]).join('').substring(0, 2).toUpperCase();

  const allMenuItems: { name: string; icon: any; path: RouteName; pmoOnly?: boolean; mapOnly?: boolean }[] = [
    { name: t('nav.dashboard'), icon: <LayoutDashboard size={22} />, path: SCREENS.HOME },
    { name: t('nav.pmoList'), icon: <ClipboardList size={22} />, path: SCREENS.PMO_LIST, pmoOnly: true },
    { name: t('nav.notebook'), icon: <MenuIcon size={22} />, path: SCREENS.NOTEBOOK },
    { name: t('nav.finance'), icon: <CircleDollarSign size={22} />, path: SCREENS.FINANCEIRO },
    { name: t('nav.map'), icon: <MapIcon size={22} />, path: SCREENS.MAP, mapOnly: true },
    { name: t('nav.changelog'), icon: <Sparkles size={22} />, path: SCREENS.CHANGELOG },
    { name: t('nav.propertyData'), icon: <Home size={22} />, path: SCREENS.PROPERTY_PROFILE },
    { name: t('nav.profile'), icon: <UserIcon size={22} />, path: SCREENS.PROFILE },
    { name: t('nav.mural'), icon: <HandHelping size={22} />, path: SCREENS.MURAL },
    { name: t('nav.coop'), icon: <Building size={22} />, path: SCREENS.COOP_ORGANIZACOES },
  ];

  const menuItems = allMenuItems.filter(item => {
    if (item.pmoOnly) return shouldShowPmo;
    if (item.mapOnly) return shouldShowMap;
    return true;
  });

  if (isAdmin || isLoadingRole) {
    menuItems.push({ name: t('nav.admin'), icon: <LayoutDashboard size={22} />, path: SCREENS.ADMIN });
    menuItems.push({ name: t('nav.liveMonitor'), icon: <MessageSquare size={22} />, path: SCREENS.LIVE_CHAT_MONITOR });
  }

  const handleLogout = async () => {
    await logout();
    goToLogin();
  };

  const handleNavigate = (path: RouteName) => {
    navigateTo(path);
    if (onClose) onClose();
  };

  const getPathForScreen = (screen: RouteName) => {
    switch (screen) {
      case SCREENS.HOME: return '/dashboard';
      case SCREENS.PMO_LIST: return '/planos';
      case SCREENS.NOTEBOOK: return '/caderno';
      case SCREENS.MAP: return '/mapa';
      case SCREENS.CHANGELOG: return '/changelog';
      case SCREENS.ADMIN: return '/admin';
      case SCREENS.LIVE_CHAT_MONITOR: return '/admin/chat';
      case SCREENS.PROFILE: return '/perfil';
      case SCREENS.PROPERTY_PROFILE: return '/propriedade';
      case SCREENS.FINANCEIRO: return '/financeiro';
      case SCREENS.COOP_ORGANIZACOES: return '/coop/organizacoes';
      case SCREENS.MURAL: return '/mural';
      default: return '';
    }
  };

  // Função, e não componente: como componente, era recriado a cada render e o
  // menu inteiro era remontado (perdia a rolagem e o alvo do guia).
  const renderConteudo = () => (
    <div className="flex flex-col h-full bg-white text-stone-900 overflow-hidden">
      {/* 1. Logo */}
      <div className="h-16 flex items-center px-5 border-b border-stone-200 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-emerald-700 rounded-xl flex items-center justify-center text-white font-outfit font-bold text-sm">
            {appInitials}
          </div>
          <span className="font-outfit font-bold text-lg tracking-tight text-stone-900 uppercase">
            {appName.toLowerCase().endsWith('org') ? (
              <>
                {appName.substring(0, appName.length - 3)}
                <span className="text-emerald-700">ORG</span>
              </>
            ) : (
              appName
            )}
          </span>
        </div>
      </div>

      {/* 1b. Property Switcher (shown when user has properties) */}
      {currentPropriedade && (
        <div className="px-3 py-3 border-b border-stone-200 shrink-0">
          <button
            onClick={() => setModalOpen(true)}
            className={cn(
              "w-full min-h-11 flex items-center gap-2.5 px-3 py-2 rounded-xl border border-stone-200",
              "bg-stone-50 hover:bg-stone-100 hover:border-stone-300 transition-colors group",
              allPropriedades.length <= 1 && "cursor-default hover:bg-stone-50 hover:border-stone-200"
            )}
            title={allPropriedades.length > 1 ? "Trocar fazenda" : currentPropriedade.nome}
            disabled={allPropriedades.length <= 1}
          >
            <Home size={16} className="text-emerald-700 shrink-0" />
            <span className="flex-1 min-w-0 text-left text-sm font-semibold text-stone-900 truncate">
              {currentPropriedade.nome}
            </span>
            {allPropriedades.length > 1 && (
              <ChevronDown size={14} className="text-stone-500 shrink-0" />
            )}
          </button>
        </div>
      )}

      {/* 2. Menu */}
      <div className="flex-1 overflow-y-auto py-4 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
        <div className="px-5 mb-2 text-[11px] font-bold text-stone-500 uppercase tracking-wider">
          {t('nav.section')}
        </div>
        <nav className="space-y-1">
          {menuItems.map((item) => {
            const isHome = item.path === SCREENS.HOME;
            const targetPath = getPathForScreen(item.path);
            let active = false;

            if (isHome) {
              active = currentPath === '/dashboard' || currentPath === '/';
            } else if (targetPath === '/admin') {
              active = currentPath === '/admin';
            } else if (item.path === SCREENS.COOP_ORGANIZACOES) {
              active = currentPath.startsWith('/coop/'); // vale também dentro de uma organização
            } else {
              active = targetPath.length > 1 && currentPath.startsWith(targetPath);
            }

            return (
              <button
                key={item.name}
                data-guia={ALVO_NO_GUIA[item.path]}
                onClick={() => handleNavigate(item.path)}
                className={cn(
                  "w-full min-h-11 flex items-center px-3.5 py-2 text-sm font-medium rounded-xl mx-2 mb-0.5 transition-colors relative max-w-[calc(100%-16px)] group outline-none focus-visible:ring-2 focus-visible:ring-emerald-700",
                  active
                    ? "bg-emerald-700 text-white font-semibold"
                    : "text-stone-700 hover:bg-stone-100 hover:text-stone-900"
                )}
              >
                <span className={cn("mr-3", active ? "text-white" : "text-stone-500 group-hover:text-stone-800")}>
                  {item.icon}
                </span>
                {item.name}
              </button>
            );
          })}
        </nav>
      </div>

      {/* 3. Rodapé */}
      <div className="p-3 border-t border-stone-200 shrink-0">
        {/* No celular, o "?" fica na barra do topo. */}
        {temGuia(currentPath) && (
          <button
            type="button"
            onClick={abrirGuia}
            className="hidden md:flex w-full min-h-11 items-center px-3.5 py-2 text-sm font-medium text-stone-700 rounded-xl hover:bg-stone-100 hover:text-stone-900 transition-colors"
          >
            <CircleHelp size={18} className="mr-3 text-emerald-700" />
            Como usar esta tela
          </button>
        )}
        <button
          onClick={handleLogout}
          className="w-full min-h-11 flex items-center px-3.5 py-2 text-sm font-medium text-stone-700 rounded-xl hover:text-red-700 hover:bg-red-50 transition-colors group"
        >
          <LogOut size={18} className="mr-3 text-stone-500 group-hover:text-red-700" />
          {t('nav.logout')}
        </button>

        <div className="mt-1 px-3.5">
            <LanguageSwitcher className="text-stone-600" />
        </div>

        <div className="mt-3 px-3.5 py-1 flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-800 font-semibold text-xs shrink-0 overflow-hidden">
            {profile?.avatar_url ? (
              avatarSrc ? <img src={avatarSrc} alt="Avatar" className="w-full h-full object-cover" /> : (email ? email.charAt(0).toUpperCase() : <UserIcon size={14} />)
            ) : email ? (
              email.charAt(0).toUpperCase()
            ) : (
              <UserIcon size={14} />
            )}
          </div>
          <div className="overflow-hidden">
            <div className="text-sm font-semibold text-stone-900 truncate">
              {displayName}
            </div>
            <div className="text-xs text-stone-500 font-medium">
              {profile?.plan_tier ? `Plano ${profile.plan_tier.toLowerCase() === 'premium' ? 'Pro' : profile.plan_tier.charAt(0).toUpperCase() + profile.plan_tier.slice(1).toLowerCase()}` : 'Plano Pro'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile Sidebar - Offcanvas Pattern */}
      <div
        className={cn(
          "fixed inset-0 z-40 md:hidden transition-all duration-300 ease-in-out",
          mobileOpen ? "opacity-100 pointer-events-auto visible" : "opacity-0 pointer-events-none invisible"
        )}
      >
        <div className="absolute inset-0 bg-stone-900/40 backdrop-blur-xs" onClick={onClose} />
        <div className={cn(
          "absolute inset-y-0 left-0 w-[280px] max-w-[85vw] bg-white shadow-soft transition-transform duration-300 ease-in-out border-r border-stone-200",
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        )}>
          {renderConteudo()}
        </div>
      </div>

      {/* Desktop Sidebar (Persistent) */}
      <aside className="hidden md:flex w-64 flex-col h-full bg-white border-r border-stone-200 text-stone-900 shrink-0 overflow-hidden">
        {renderConteudo()}
      </aside>

      {/* Property Selector Modal */}
      <PropertySelectorModal isOpen={modalOpen} onClose={() => setModalOpen(false)} />
    </>
  );
};

export default Sidebar;
