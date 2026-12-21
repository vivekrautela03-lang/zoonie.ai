"use client";

import React from "react";

interface ZoonieLogoProps {
  /** 'full' shows the infinity icon + ZOONIE wordmark; 'mark' shows only the infinity emblem */
  variant?: "full" | "mark";
  /** 'auto' adapts to light/dark theme; 'light' forces white ink; 'dark' forces black ink */
  tone?: "auto" | "light" | "dark";
  className?: string;
  alt?: string;
}

export function ZoonieLogo({
  variant = "full",
  tone = "auto",
  className = "h-10 w-auto",
  alt = "Zoonie",
}: ZoonieLogoProps) {
  const darkInkSrc =
    variant === "full" ? "/zoonie-logo-dark.png" : "/zoonie-mark-dark.png";
  const lightInkSrc =
    variant === "full" ? "/zoonie-logo-light.png" : "/zoonie-mark-light.png";

  if (tone === "light") {
    return (
      <img
        src={lightInkSrc}
        alt={alt}
        className={`select-none object-contain ${className}`}
        draggable={false}
      />
    );
  }

  if (tone === "dark") {
    return (
      <img
        src={darkInkSrc}
        alt={alt}
        className={`select-none object-contain ${className}`}
        draggable={false}
      />
    );
  }

  return (
    <>
      <img
        src={darkInkSrc}
        alt={alt}
        className={`block dark:hidden select-none object-contain ${className}`}
        draggable={false}
      />
      <img
        src={lightInkSrc}
        alt={alt}
        className={`hidden dark:block select-none object-contain ${className}`}
        draggable={false}
      />
    </>
  );
}
