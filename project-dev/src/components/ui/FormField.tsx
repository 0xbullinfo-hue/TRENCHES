import React from 'react';
import { cn } from './cn';

export interface FormFieldProps {
  id: string;
  label: string;
  hint?: string;
  error?: string | null;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}

export const FormField: React.FC<FormFieldProps> = ({
  id,
  label,
  hint,
  error,
  required = false,
  children,
  className,
}) => {
  return (
    <div className={cn('space-y-1.5', className)}>
      <label
        htmlFor={id}
        className="block font-mono text-[11px] font-bold uppercase tracking-[0.07em] text-[#465547]"
      >
        {label}
        {required ? <span className="text-[#B64032] ml-1">*</span> : null}
      </label>
      {children}
      {error ? (
        <p className="font-sans text-xs text-[#B64032]" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="font-sans text-xs text-[#667365]">{hint}</p>
      ) : null}
    </div>
  );
};
