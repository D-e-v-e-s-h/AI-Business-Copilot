"use client";

import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from "react";

import { tokens } from "./tokens";

export type ButtonVariant = "primary" | "secondary" | "ghost";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  children?: ReactNode;
}

const variantStyle: Record<ButtonVariant, CSSProperties> = {
  primary: {
    background: tokens.color.primary,
    color: tokens.color.primaryText,
    border: `1px solid ${tokens.color.primary}`
  },
  secondary: {
    background: tokens.color.background,
    color: tokens.color.text,
    border: `1px solid ${tokens.color.border}`
  },
  ghost: {
    background: "transparent",
    color: tokens.color.text,
    border: "1px solid transparent"
  }
};

export const Button = ({ variant = "primary", style, disabled, ...rest }: ButtonProps) => (
  <button
    type="button"
    disabled={disabled}
    style={{
      fontFamily: tokens.font.family,
      fontSize: tokens.font.size.md,
      padding: `${tokens.space(2)} ${tokens.space(3)}`,
      borderRadius: tokens.radius.sm,
      cursor: disabled === true ? "not-allowed" : "pointer",
      opacity: disabled === true ? 0.6 : 1,
      ...variantStyle[variant],
      ...style
    }}
    {...rest}
  />
);
