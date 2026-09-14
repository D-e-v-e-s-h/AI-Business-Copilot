"use client";

import type { InputHTMLAttributes } from "react";

import { tokens } from "./tokens";

export type InputProps = InputHTMLAttributes<HTMLInputElement>;

export const Input = ({ style, ...rest }: InputProps) => (
  <input
    style={{
      fontFamily: tokens.font.family,
      fontSize: tokens.font.size.md,
      color: tokens.color.text,
      background: tokens.color.background,
      padding: `${tokens.space(2)} ${tokens.space(3)}`,
      border: `1px solid ${tokens.color.border}`,
      borderRadius: tokens.radius.sm,
      width: "100%",
      boxSizing: "border-box",
      ...style
    }}
    {...rest}
  />
);
