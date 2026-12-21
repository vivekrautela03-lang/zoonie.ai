"use client";

import React from "react";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "./ThemeProvider";

interface ThemeToggleProps {
  variant?: "default" | "onDark";
  className?: string;
}

export function ThemeToggle({ variant = "default", className = "" }: ThemeToggleProps) {
  const { theme, toggleTheme, mounted } = useTheme();

  const baseStyles =
    variant === "onDark"
      ? "border-white/15 bg-white/10 text-white hover:bg-white/20"
      : "border-[#d9d9e3] dark:border-white/15 bg-white/80 dark:bg-[#2a2a2a] text-[#0d0d0d] dark:text-[#ececec] hover:bg-[#f4f4f6] dark:hover:bg-[#353535]";

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-all duration-200 cursor-pointer backdrop-blur-md ${baseStyles} ${className}`}
    >
      {mounted && theme === "dark" ? (
        <>
          <Sun className="h-3.5 w-3.5 text-amber-300" />
          <span>Light</span>
        </>
      ) : (
        <>
          <Moon className="h-3.5 w-3.5" />
          <span>Dark</span>
        </>
      )}
    </button>
  );
}
