import React, { forwardRef } from 'react';
import { cn } from './cn';
import { INK_LAYOUT } from '@/lib/theme/inkTokens';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  padding?: 'none' | 'sm' | 'md';
  theme?: 'legacy' | 'ink';
}

export const Card = forwardRef<HTMLDivElement, CardProps>(
  ({ className, padding = 'md', theme = 'legacy', children, ...props }, ref) => {
    const paddings = {
      none: '',
      sm: 'p-4', // 16px
      md: 'p-5', // 20px
    };

    const surfaceClass =
      theme === 'ink'
        ? INK_LAYOUT.card
        : 'bg-surface border border-border-default rounded-xl shadow-none';

    return (
      <div
        ref={ref}
        className={cn(surfaceClass, paddings[padding], className)}
        {...props}
      >
        {children}
      </div>
    );
  }
);

Card.displayName = 'Card';

export const CardHeader = forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, children, ...props }, ref) => (
    <div ref={ref} className={cn('flex flex-col space-y-1.5', className)} {...props}>
      {children}
    </div>
  )
);
CardHeader.displayName = 'CardHeader';

export const CardBody = forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, children, ...props }, ref) => (
    <div ref={ref} className={cn('pt-0', className)} {...props}>
      {children}
    </div>
  )
);
CardBody.displayName = 'CardBody';

export const CardFooter = forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, children, ...props }, ref) => (
    <div ref={ref} className={cn('flex items-center pt-4 border-t border-border-default', className)} {...props}>
      {children}
    </div>
  )
);
CardFooter.displayName = 'CardFooter';
