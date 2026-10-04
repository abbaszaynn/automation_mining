"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";

export type MapLease = {
  id: string;
  name: string;
  leaseNo: string;
  status: string;
  companyName: string;
  polygon: { lat: number; lng: number }[] | null;
};

const STATUS_COLOR: Record<string, string> = {
  active: "#2c7a4b",
  renewal_due: "#c47f12",
  applied: "#2b5a87",
  suspended: "#b42318",
  expired: "#b42318",
  relinquished: "#7a7266",
};

/**
 * Lease boundaries on a satellite/terrain base. Leaflet is loaded only in the
 * browser; polygons are coloured by licence status (labelled in the legend).
 */
export function LeaseMap({ leases, height = 460, focusId }: { leases: MapLease[]; height?: number; focusId?: string }) {
  const el = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let map: import("leaflet").Map | null = null;
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !el.current) return;
      map = L.map(el.current, { scrollWheelZoom: false, attributionControl: true });
      const terrain = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 17,
        attribution: "© OpenStreetMap",
      });
      const satellite = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
        maxZoom: 17,
        attribution: "Imagery © Esri",
      });
      satellite.addTo(map);
      L.control.layers({ Satellite: satellite, Map: terrain }, undefined, { position: "topright" }).addTo(map);

      const bounds = L.latLngBounds([]);
      for (const l of leases) {
        if (!l.polygon?.length) continue;
        const color = STATUS_COLOR[l.status] ?? "#a9541f";
        const poly = L.polygon(
          l.polygon.map((p) => [p.lat, p.lng] as [number, number]),
          { color, weight: l.id === focusId ? 3 : 2, fillColor: color, fillOpacity: l.id === focusId ? 0.35 : 0.2 }
        ).addTo(map);
        const box = document.createElement("div");
        box.innerHTML = `<strong></strong><br><span></span><br><a>Open lease →</a>`;
        (box.querySelector("strong") as HTMLElement).textContent = l.name;
        (box.querySelector("span") as HTMLElement).textContent = `${l.leaseNo} · ${l.companyName}`;
        const a = box.querySelector("a") as HTMLAnchorElement;
        a.href = `/leases/${l.id}`;
        poly.bindPopup(box);
        // Boundaries are a few km across: at regional zoom they vanish, so
        // each site also gets a marker that is always visible.
        if (!focusId) {
          const c = poly.getBounds().getCenter();
          L.circleMarker(c, { radius: 7, color: "#fff", weight: 2, fillColor: color, fillOpacity: 1 })
            .addTo(map)
            .bindTooltip(l.name, { direction: "top", offset: [0, -6] })
            .bindPopup(box);
        }
        if (!focusId || l.id === focusId) bounds.extend(poly.getBounds());
      }
      if (bounds.isValid()) map.fitBounds(bounds, { padding: [24, 24], maxZoom: focusId ? 13 : 9 });
      else map.setView([35.9, 74.5], 7);
    })();
    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [leases, focusId]);

  return (
    <div>
      <div ref={el} style={{ height }} className="z-0 w-full overflow-hidden rounded-xl border border-line" role="region" aria-label="Map of lease boundaries" />
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2" aria-label="Legend">
        {[
          ["active", "Active"],
          ["renewal_due", "Renewal due"],
          ["expired", "Expired / suspended"],
          ["applied", "Applied"],
        ].map(([k, label]) => (
          <li key={k} className="flex items-center gap-1.5">
            <span className="inline-block size-2.5 rounded-sm" style={{ background: STATUS_COLOR[k] }} />
            {label}
          </li>
        ))}
      </ul>
    </div>
  );
}
