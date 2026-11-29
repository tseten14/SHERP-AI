import { Wordmark } from "./Wordmark";

export function SiteFooter({ mapPath }: { mapPath: string }) {
  return (
    <footer className="site-footer">
      <div className="wrap footer-inner">
        <div>
          <Wordmark to={mapPath} />
          <p>Geospatial and energy-data studio · building footprint editor</p>
        </div>
      </div>
    </footer>
  );
}