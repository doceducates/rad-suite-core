'use client';

// Layer 4: Workstation Main Navbar (<160 lines)
import React, { useState, useEffect } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { WorkstationThemeDropdown } from './workstation-theme-dropdown';
import { AtlasNavbarControls } from './atlas-navbar-controls';
import { Button } from '@/components/ui/button';
import { LogOut, User as UserIcon, Menu } from 'lucide-react';
import { RadSuiteLogo } from '@/components/brand/radsuite-logo';
import { DesktopHistoryControls } from '@/components/common/DesktopHistoryControls';
import { WorkstationGuideModal } from '@/components/workstation/WorkstationGuideModal';
import { PluginSlot } from '@/components/plugins/PluginSlot';
import { HmisLogoutButton } from '@/components/hmis/hmis-logout-button';

interface NavbarProps {
  userName?: string;
  userRole?: string;
  onOpenMobileNav?: () => void;
}

export function Navbar({
  userName = 'Lead Radiologist',
  userRole = 'Consultant Radiologist',
  onOpenMobileNav,
}: NavbarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [showGuide, setShowGuide] = useState(false);

  const isAtlas = pathname === '/atlas' || pathname?.startsWith('/atlas');

  useEffect(() => {
    const handleOpen = () => setShowGuide(true);
    window.addEventListener('open-workstation-guide', handleOpen);
    return () => window.removeEventListener('open-workstation-guide', handleOpen);
  }, []);

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      router.push('/login');
      router.refresh();
    } catch {
      router.push('/login');
    }
  };

  return (
    <header className="h-14 border-b border-outline-variant/60 bg-surface/85 backdrop-blur-md px-3 sm:px-5 flex items-center justify-between sticky top-0 z-30 transition-colors select-none shrink-0 gap-2">
      {/* Left: Mobile Nav, Logo & Viewport History Navigation */}
      <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
        <button
          type="button"
          onClick={onOpenMobileNav}
          className="md:hidden p-1.5 rounded-lg text-secondary hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
          aria-label="Open navigation menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* Mobile-only brand logo mark when sidebar is hidden */}
        <div className="md:hidden">
          <RadSuiteLogo variant="compact" size="sm" href="/dashboard" />
        </div>

        {/* Desktop History & Viewport Navigation Controls (hidden on mobile screen) */}
        <DesktopHistoryControls className="hidden md:inline-flex" />
      </div>

      {/* Center: Dynamic Contextual Slot (Atlas Search & Quick-Resume) */}
      <div className="flex-1 flex items-center justify-center px-1 sm:px-3 min-w-0">
        {isAtlas && <AtlasNavbarControls />}
      </div>

      {/* Right: Actions, Plugins, Unified Theme Switcher & Profile */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
        <PluginSlot slotId="workstation:toolbar" />

        <HmisLogoutButton variant="header" />

        <div className="h-4 w-px bg-outline-variant/60" />

        {/* Unified Workstation Mode + 3D Aesthetic Theme Dropdown */}
        <WorkstationThemeDropdown />

        <div className="h-4 w-px bg-outline-variant/60" />

        {/* User Profile */}
        <button
          type="button"
          onClick={() => {
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('open-founder-welcome'));
            }
          }}
          className="flex items-center gap-2 text-left p-1 rounded-xl hover:bg-surface-container transition-colors cursor-pointer"
          title="About Rad Suite Workstation"
        >
          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-primary/15 border border-primary/30 flex items-center justify-center text-primary font-bold text-xs shrink-0">
            <UserIcon className="w-3.5 h-3.5 text-primary" />
          </div>
          <div className="hidden lg:block">
            <div className="text-xs font-semibold text-on-surface leading-tight truncate max-w-[120px]">{userName}</div>
            <div className="text-[10px] text-secondary leading-tight capitalize truncate max-w-[120px]">{userRole}</div>
          </div>
        </button>

        {/* Sign Out */}
        <Button
          variant="ghost"
          size="sm"
          onClick={handleLogout}
          className="text-secondary hover:text-error p-1.5 sm:p-2 cursor-pointer"
          title="Sign Out"
        >
          <LogOut className="w-4 h-4" />
        </Button>
      </div>

      <WorkstationGuideModal isOpen={showGuide} onClose={() => setShowGuide(false)} />
    </header>
  );
}
