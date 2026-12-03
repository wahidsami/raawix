import React from 'react';

interface PageContainerProps {
  children: React.ReactNode;
  className?: string;
}

/**
 * Standard main content container for Dashboard pages.
 * Enforces consistent max-width, vertical rhythm, and zero horizontal overflow.
 */
export function PageContainer({ children, className = '' }: PageContainerProps) {
  return (
    <div className={`max-w-[1600px] mx-auto w-full space-y-6 min-w-0 ${className}`}>
      {children}
    </div>
  );
}
