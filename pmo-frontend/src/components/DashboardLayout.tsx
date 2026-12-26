// src/components/DashboardLayout.tsx

import React, { useEffect, useState, ReactNode } from 'react';
import Sidebar from './Sidebar';
import Navbar from './Navbar';
import { useAuth } from '../context/AuthContext';
import { useLocation } from 'react-router-dom';
import { cn } from '../utils/cn';
import { EVENTO_MENU_DO_GUIA } from './Common/passosDoGuia';

interface DashboardLayoutProps {
    children: ReactNode;
}

const DashboardLayout: React.FC<DashboardLayoutProps> = ({ children }) => {
    const [mobileOpen, setMobileOpen] = useState(false);
    const { user, logout, propertyContextKey } = useAuth();
    const location = useLocation();

    const isMapView = location.pathname === '/mapa';

    useEffect(() => {
        const aoPedirMenu = (e: Event) => setMobileOpen((e as CustomEvent<boolean>).detail);
        window.addEventListener(EVENTO_MENU_DO_GUIA, aoPedirMenu);
        return () => window.removeEventListener(EVENTO_MENU_DO_GUIA, aoPedirMenu);
    }, []);

    const handleDrawerToggle = () => {
        setMobileOpen(!mobileOpen);
    };

    return (
        <div className="flex h-screen w-full bg-slate-100 overflow-hidden relative">
            {/* Sidebar with Z-Index Shield */}
            <div className="z-[100] relative md:flex shrink-0">
                <Sidebar
                    mobileOpen={mobileOpen}
                    onClose={() => setMobileOpen(false)}
                    user={user}
                    logout={logout}
                />
            </div>

            {/* Main Content Area */}
            <div className="flex-1 flex flex-col min-w-0 w-full overflow-hidden relative bg-slate-100">
                {/* Abaixo das janelas (z-50 em diante): acima delas, cortava o topo de cada uma. */}
                <Navbar onMenuClick={handleDrawerToggle} className="relative z-40" />

                {/*
                 * FENCE KEY: propertyContextKey changes whenever the user switches farms.
                 * React treats this as a new element, unmounting all children and wiping
                 * their local state — preventing data leakage between properties.
                 */}
                <main
                    key={propertyContextKey}
                    className={cn(
                        "flex-1 w-full relative scroll-smooth",
                        isMapView
                            ? "p-0 overflow-hidden"
                            : "p-3 md:p-6 overflow-y-auto overflow-x-hidden"
                    )}
                >
                    <div className={cn(
                        "w-full h-full box-border",
                        isMapView ? "h-full w-full" : "max-w-7xl mx-auto sm:px-4"
                    )}>
                        {children}
                    </div>
                </main>
            </div>
        </div>
    );
};

export default DashboardLayout;
