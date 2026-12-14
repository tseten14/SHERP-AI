import Image from "next/image";
import type { ReactNode } from "react";
import { AccountMapAnimation } from "./account-map-animation";
import "./account-layout.css";

export function AccountLayout({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="wrap account-page" aria-labelledby="account-title">
      <div className="account-layout">
        <div className="account-main">
          <div className="account-content">
            <h1 id="account-title">{title}</h1>
            <p className="account-description">{description}</p>
            {children}
          </div>
        </div>
        <figure className="account-map">
          <Image
            src="/art/ann-arbor-inventory.webp"
            alt=""
            fill
            unoptimized
            loading="eager"
          />
          <AccountMapAnimation />
          <figcaption>
            <p className="account-map-location">Ann Arbor, Michigan</p>
            <p>Street network and surveyed trees</p>
            <small>© OpenStreetMap contributors · City of Ann Arbor</small>
          </figcaption>
        </figure>
      </div>
    </section>
  );
}
