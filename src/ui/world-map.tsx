"use client";

import { usePreference } from "@ui-sdk/react/preferences";
import createGlobe, { type Marker } from "cobe";
import { useEffect, useRef } from "react";
import { colorScheme } from "./color-scheme.ts";
import { countryCentroids } from "./country-centroids.ts";
import { countryNames } from "./country-flag.tsx";
import { storyPageHref } from "./story-page-url.ts";

const ASPECT_RATIO = 2;
const MAX_DEVICE_PIXEL_RATIO = 2;
const MIN_MARKER_SIZE = 0.02;
const MAX_MARKER_SIZE = 0.08;
/** Velocidad del desplazamiento horizontal: una vuelta completa cada 2 minutos. */
const PAN_SPEED = (2 * Math.PI) / 120; // radianes por segundo

/** País con su cantidad de Historias, tal como lo devuelve `listStoryCountsByCountry`. */
export type MapCountry = { country: string; count: number };

function parseRgb(value: string): [number, number, number] {
  const channels = value
    .match(/\d+(?:\.\d+)?/g)
    ?.slice(0, 3)
    .map(Number);
  if (!channels || channels.length < 3) return [0.5, 0.5, 0.5];
  return [channels[0] / 255, channels[1] / 255, channels[2] / 255];
}

function isDarkTheme() {
  const scheme = document.documentElement.dataset.colorScheme;
  if (scheme === "dark") return true;
  if (scheme === "light") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function readThemeColors() {
  const styles = getComputedStyle(document.body);
  return {
    background: parseRgb(styles.backgroundColor),
    foreground: parseRgb(styles.color),
  };
}

/** Resuelve `--primary` (light-dark) con una sonda: los marcadores son links, así que van en azul. */
function readPrimaryColor() {
  const probe = document.createElement("span");
  probe.style.display = "none";
  probe.style.color = "var(--primary)";
  document.body.append(probe);
  const color = parseRgb(getComputedStyle(probe).color);
  probe.remove();
  return color;
}

function markerSize(count: number, maxCount: number) {
  return MIN_MARKER_SIZE + (MAX_MARKER_SIZE - MIN_MARKER_SIZE) * Math.sqrt(count / maxCount);
}

function flagEmoji(code: string) {
  return String.fromCodePoint(
    ...[...code.toUpperCase()].map((letter) => 0x1f1a5 + letter.charCodeAt(0)),
  );
}

/** Link invisible anclado al marker de cobe: el punto lo dibuja el canvas y este lo vuelve clickeable. */
function createPin({ country, count }: MapCountry) {
  const id = country.toLowerCase();
  const name = countryNames.of(country) ?? country;
  const stories = `${count} ${count === 1 ? "Historia" : "Historias"}`;

  const pin = document.createElement("a");
  pin.href = storyPageHref(1, { country });
  pin.className = "map-pin";
  pin.setAttribute("style", `position-anchor: --cobe-${id};`);
  pin.setAttribute("aria-label", `${name}: ${stories}`);

  const label = document.createElement("span");
  label.className = "map-pin-label";
  label.append(`${flagEmoji(country)} ${name} · ${stories}`);
  pin.append(label);
  return pin;
}

/** Mapamundi plano y centrado, con un marcador por país que tiene Historias. */
export function WorldMap({ countries }: { countries: ReadonlyArray<MapCountry> }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const globeRef = useRef<ReturnType<typeof createGlobe> | null>(null);
  const { resolved } = usePreference(colorScheme);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const canvas = document.createElement("canvas");
    canvas.style.display = "block";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.mixBlendMode = isDarkTheme() ? "screen" : "multiply";
    canvasRef.current = canvas;
    container.append(canvas);

    const colors = readThemeColors();
    const width = Math.max(1, Math.round(container.clientWidth));

    const maxCount = Math.max(0, ...countries.map(({ count }) => count));
    const markers: Marker[] = [];
    const pins: HTMLAnchorElement[] = [];
    for (const entry of countries) {
      const centroid = countryCentroids[entry.country];
      if (!centroid) continue;
      markers.push({
        location: [centroid[0], centroid[1]],
        size: markerSize(entry.count, maxCount),
        id: entry.country.toLowerCase(),
      });
      pins.push(createPin(entry));
    }

    const globe = createGlobe(canvas, {
      width,
      height: Math.max(1, Math.round(width / ASPECT_RATIO)),
      devicePixelRatio: Math.min(window.devicePixelRatio || 1, MAX_DEVICE_PIXEL_RATIO),
      phi: -Math.PI / 2,
      theta: 0,
      dark: isDarkTheme() ? 1.2 : 0,
      diffuse: 1.2,
      mapSamples: 8000,
      mapBrightness: 12,
      scale: 1.25,
      baseColor: colors.background,
      markerColor: readPrimaryColor(),
      glowColor: colors.background,
      markers,
      flatten: 1,
    });
    globeRef.current = globe;

    // cobe mueve el canvas adentro de su propio wrapper; los anchors de los markers viven ahí.
    canvas.parentElement?.append(...pins);

    // Desplazamiento horizontal continuo: girar la longitud (phi) recorre el mapa en un anillo
    // infinito y los anchors de cobe mantienen los pins pegados a sus marcadores. Se pausa al
    // apuntar o enfocar un marcador, y no arranca si se prefiere reducir el movimiento.
    let stopPan: (() => void) | undefined;
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      let phi = -Math.PI / 2;
      let frame: number | null = null;
      let last = performance.now();
      let hovering = false;
      let focusing = false;

      const loop = (now: number) => {
        // El delta se acota para que volver a la pestaña después de un rato no adelante el mapa.
        const delta = Math.min(now - last, 100);
        last = now;
        phi = (phi + (PAN_SPEED * delta) / 1000) % (2 * Math.PI);
        globe.update({ phi });
        frame = requestAnimationFrame(loop);
      };
      const start = () => {
        if (frame === null) {
          last = performance.now();
          frame = requestAnimationFrame(loop);
        }
      };
      const stop = () => {
        if (frame !== null) {
          cancelAnimationFrame(frame);
          frame = null;
        }
      };
      const sync = () => (hovering || focusing ? stop() : start());

      const onPointerEnter = () => {
        hovering = true;
        sync();
      };
      const onPointerLeave = () => {
        hovering = false;
        sync();
      };
      const onFocusIn = () => {
        focusing = true;
        sync();
      };
      const onFocusOut = (event: FocusEvent) => {
        if (!container.contains(event.relatedTarget as Node | null)) {
          focusing = false;
          sync();
        }
      };

      container.addEventListener("pointerenter", onPointerEnter);
      container.addEventListener("pointerleave", onPointerLeave);
      container.addEventListener("focusin", onFocusIn);
      container.addEventListener("focusout", onFocusOut);

      start();
      stopPan = () => {
        stop();
        container.removeEventListener("pointerenter", onPointerEnter);
        container.removeEventListener("pointerleave", onPointerLeave);
        container.removeEventListener("focusin", onFocusIn);
        container.removeEventListener("focusout", onFocusOut);
      };
    }

    const resizeObserver = new ResizeObserver(() => {
      const nextWidth = Math.max(1, Math.round(container.clientWidth));
      globe.update({
        width: nextWidth,
        height: Math.max(1, Math.round(nextWidth / ASPECT_RATIO)),
      });
    });
    resizeObserver.observe(container);

    return () => {
      stopPan?.();
      resizeObserver.disconnect();
      canvasRef.current = null;
      globeRef.current = null;
      globe.destroy();
      container.replaceChildren();
    };
  }, [countries]);

  useEffect(() => {
    const globe = globeRef.current;
    if (!globe || resolved === "unknown") return;

    const colors = readThemeColors();
    if (canvasRef.current) {
      canvasRef.current.style.mixBlendMode = resolved === "dark" ? "screen" : "multiply";
    }
    globe.update({
      dark: resolved === "dark" ? 1.2 : 0,
      baseColor: colors.background,
      markerColor: readPrimaryColor(),
      glowColor: colors.background,
    });
  }, [resolved]);

  return (
    <figure className="mx-auto w-full max-w-5xl">
      <div ref={containerRef} className="relative aspect-[2/1] w-full overflow-hidden rounded-xl" />
      <figcaption className="sr-only">
        Mapa mundial con marcadores en los países donde ocurren Historias.
      </figcaption>
    </figure>
  );
}
