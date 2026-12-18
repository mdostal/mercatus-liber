"use client";

import type { ButtonHTMLAttributes } from "react";

/** A submit button that asks "are you sure?" first. Without JavaScript it submits straight away. */
export function ConfirmSubmit({ message, children, ...rest }: { message: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="submit"
      {...rest}
      onClick={(event) => {
        if (!window.confirm(message)) event.preventDefault();
      }}
    >
      {children}
    </button>
  );
}
