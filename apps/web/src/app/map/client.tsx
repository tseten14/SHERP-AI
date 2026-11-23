"use client";
import dynamic from "next/dynamic";
export default dynamic(()=>import("@/components/navigation/app"),{ssr:false,loading:()=> <p className="wrap" role="status">Opening the Ann Arbor map…</p>});
