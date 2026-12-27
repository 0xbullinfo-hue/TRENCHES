import React from 'react';
import { cn } from './cn';

export interface AppShellProps {
  header?: React.ReactNode;
  sidebar?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export const AppShell: React.FC<AppShellProps> = ({
  header,
  sidebar,
  footer,
  children,
  className,
}) => {
  return (
    <div className={cn('min-h-screen flex flex-col bg-[#F7F0D9] text-[#142015]', className)}>
      {header}
      <div className="flex-1 flex flex-col md:flex-row max-w-[1360px] w-full mx-auto px-4 sm:px-6 lg:px-8 gap-6 py-6">
        {sidebar}
        <main className="flex-1 min-w-0 space-y-6">{children}</main>
      </div>
      {footer}
    </div>
  );
};

export interface AppSidebarProps {
  children: React.ReactNode;
  className?: string;
  'aria-label'?: string;
}

export const AppSidebar: React.FC<AppSidebarProps> = ({
  children,
  className,
  'aria-label': ariaLabel = 'Workspace navigation',
}) => {
  return (
    <aside
      aria-label={ariaLabel}
      className={cn(
        'w-full md:w-64 shrink-0 rounded-[16px] bg-[#FFFDF2] border border-[#263B2A]/25 p-3 h-fit',
        className
      )}
    >
      {children}
    </aside>
  );
};

export interface AppHeaderProps {
  children: React.ReactNode;
  className?: string;
}

export const AppHeader: React.FC<AppHeaderProps> = ({ children, className }) => {
  return (
    <header
      className={cn(
        'sticky top-0 z-40 h-16 bg-[#F7F0D9]/95 backdrop-blur-sm border-b border-[#263B2A]/20 flex items-center',
        className
      )}
    >
      {children}
    </header>
  );
};
