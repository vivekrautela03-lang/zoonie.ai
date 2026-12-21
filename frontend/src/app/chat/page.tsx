"use client";

import React, { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { ZoonieLogo } from "@/components/ZoonieLogo";
import { ZoonieAppShell } from "@/components/layout/ZoonieAppShell";
import { useAuth } from "@/stores/AuthContext";

export default function ZoonieMainAppPage() {
  const router = useRouter();
  const { user, loading } = useAuth();

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    }
  }, [loading, user, router]);

  if (loading || !user) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#fafafb] dark:bg-[#141519] text-[#111217] dark:text-[#f3f4f6] gap-4">
        <ZoonieLogo variant="mark" className="h-10 w-auto" />
        <div className="flex items-center gap-2 text-xs text-[#5a5f6d] dark:text-[#a1a7b5]">
          <Loader2 className="h-4 w-4 animate-spin text-[#5b5ce6]" />
          <span>Loading your local ZOONIE workspace...</span>
        </div>
      </div>
    );
  }

  return <ZoonieAppShell />;
}
