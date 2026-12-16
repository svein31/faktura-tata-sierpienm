"use client";
import dynamic from "next/dynamic";
export const QuickSetup = dynamic(() => import("./setup").then((m) => m.QuickSetup), { ssr: false });
