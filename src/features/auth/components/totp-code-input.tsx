"use client";

import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";

/** Six-digit code field shared by the login step and the security settings. */
export function TotpCodeInput({
  id,
  value,
  onChange,
  onComplete,
  disabled,
  invalid,
  autoFocus,
  describedBy,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  onComplete?: (value: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
  describedBy?: string;
}) {
  return (
    <InputOTP
      id={id}
      maxLength={6}
      value={value}
      onChange={onChange}
      onComplete={onComplete}
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="^\d*$"
      autoFocus={autoFocus}
      disabled={disabled}
      aria-describedby={describedBy}
      aria-invalid={invalid || undefined}
      containerClassName="justify-center"
    >
      {/* Slightly smaller than the login code so six slots fit inside a card at 360 px. */}
      <InputOTPGroup className="gap-1.5">
        {Array.from({ length: 6 }, (_, i) => (
          <InputOTPSlot key={i} index={i} aria-invalid={invalid} className="size-10 text-lg" />
        ))}
      </InputOTPGroup>
    </InputOTP>
  );
}
