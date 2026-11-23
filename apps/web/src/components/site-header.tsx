"use client";
import Link from "next/link";
import { useEffect } from "react";
export function SiteHeader() {
  useEffect(()=>{const saved=localStorage.getItem("sherpai-theme");const value=saved?saved==="dark":window.matchMedia("(prefers-color-scheme: dark)").matches;document.documentElement.dataset.theme=value?"dark":"light";},[]);
  function toggleTheme(){const next=document.documentElement.dataset.theme!=="dark";document.documentElement.dataset.theme=next?"dark":"light";localStorage.setItem("sherpai-theme",next?"dark":"light");}
  return <header className="site-header"><div className="wrap header-inner"><Link className="wordmark" href="/" ><span className="mark" aria-hidden="true">S</span> SHERP-AI</Link><nav aria-label="Main navigation"><Link href="/platform">Platform</Link><Link href="/work">Work</Link><Link href="/capabilities">Capabilities</Link><Link href="/approach">Approach</Link><Link href="/about">About</Link></nav><div className="header-actions"><button className="theme-toggle" onClick={toggleTheme} aria-label="Toggle color theme">◐</button><Link className="button small" href="/contact">Request a pilot</Link></div></div></header>;
}
