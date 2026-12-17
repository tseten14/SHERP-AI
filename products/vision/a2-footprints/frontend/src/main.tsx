import { BrowserRouter } from "react-router-dom";
import React from "react";
import ReactDOM from "react-dom/client";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "../../../../../packages/tokens/src/styles.css";
import "../../../../../packages/tokens/src/chrome.css";
import "./styles/sherp-global.css";
import "./styles/map-shell.css";
import "./styles/sherp-panels.css";
import "./index.css";
import "./styles/scan-tools.css";
import AreaApp from "./AreaApp";

L.Control.Attribution.prototype.options.prefix = false;

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, "") || "/"}><AreaApp /></BrowserRouter>
  </React.StrictMode>,
);
