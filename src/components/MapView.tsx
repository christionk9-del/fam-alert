"use client";

import { useEffect, useRef } from "react";
import type { Map as LeafletMap, LayerGroup } from "leaflet";

export type MapMember = {
  id: string;
  name: string;
  lat: number | null;
  lng: number | null;
  approximate: boolean;
  driving: boolean;
  self: boolean;
};

export type MapPlace = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  radius_m: number;
};

type Props = {
  members: MapMember[];
  places: MapPlace[];
  history: { lat: number; lng: number }[];
  pickMode: boolean;
  onPick?: (lat: number, lng: number) => void;
};

export default function MapView({ members, places, history, pickMode, onPick }: Props) {
  const nodeRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const layerRef = useRef<LayerGroup | null>(null);
  const fitted = useRef(false);

  useEffect(() => {
    let cancelled = false;
    async function setup() {
      const L = await import("leaflet");
      if (cancelled || !nodeRef.current || mapRef.current) return;
      const map = L.map(nodeRef.current, { zoomControl: true }).setView([39.5, -98.35], 4);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap",
        maxZoom: 19,
      }).addTo(map);
      layerRef.current = L.layerGroup().addTo(map);
      mapRef.current = map;
      map.on("click", (event) => {
        if (pickMode) onPick?.(event.latlng.lat, event.latlng.lng);
      });
    }
    void setup();
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
    };
    // Map is created once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.off("click");
    map.on("click", (event) => {
      if (pickMode) onPick?.(event.latlng.lat, event.latlng.lng);
    });
  }, [pickMode, onPick]);

  useEffect(() => {
    let cancelled = false;
    async function draw() {
      const L = await import("leaflet");
      const map = mapRef.current;
      const layer = layerRef.current;
      if (cancelled || !map || !layer) return;
      layer.clearLayers();
      const bounds: [number, number][] = [];
      for (const place of places) {
        L.circle([place.lat, place.lng], {
          radius: place.radius_m,
          color: "#3ec6b0",
          weight: 1,
          fillOpacity: 0.12,
        }).addTo(layer);
        L.marker([place.lat, place.lng], {
          icon: L.divIcon({
            className: "place-pin",
            html: `<span>${escapeHtml(place.name)}</span>`,
            iconSize: [80, 24],
          }),
        }).addTo(layer);
        bounds.push([place.lat, place.lng]);
      }
      if (history.length > 1) {
        L.polyline(
          history.map((point) => [point.lat, point.lng] as [number, number]),
          { color: "#f0b429", weight: 3, opacity: 0.8 },
        ).addTo(layer);
      }
      for (const member of members) {
        if (member.lat == null || member.lng == null) continue;
        const color = member.self ? "#f0b429" : member.driving ? "#ff6b4a" : "#7dd3fc";
        L.circleMarker([member.lat, member.lng], {
          radius: member.self ? 10 : 8,
          color,
          fillColor: color,
          fillOpacity: 0.9,
          weight: 2,
        })
          .bindTooltip(plainLabel(`${member.name}${member.approximate ? " · approximate" : ""}`), {
            permanent: true,
            direction: "top",
            className: "member-label",
          })
          .addTo(layer);
        if (member.approximate) {
          L.circle([member.lat, member.lng], {
            radius: 400,
            color: "#7dd3fc",
            weight: 1,
            fillOpacity: 0.08,
          }).addTo(layer);
        }
        bounds.push([member.lat, member.lng]);
      }
      if (!fitted.current && bounds.length > 0) {
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
        fitted.current = true;
      }
    }
    void draw();
    return () => {
      cancelled = true;
    };
  }, [members, places, history]);

  return <div ref={nodeRef} className={`map ${pickMode ? "map-pick" : ""}`} />;
}

function plainLabel(value: string) {
  const label = document.createElement("span");
  label.textContent = value;
  return label;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
