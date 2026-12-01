/** Required wherever OpenSkiData runs, lifts, or ski areas are shown. */
export const OPENSKIDATA_ATTRIBUTION = {
  text: "© OpenStreetMap contributors (ODbL), OpenSkiMap",
  /** For MapLibre's `attribution` source option. */
  html:
    '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> ' +
    '(<a href="https://opendatacommons.org/licenses/odbl/" target="_blank" rel="noopener">ODbL</a>), ' +
    '<a href="https://openskimap.org" target="_blank" rel="noopener">OpenSkiMap</a>',
  links: [
    { label: "OpenStreetMap contributors", href: "https://www.openstreetmap.org/copyright" },
    { label: "ODbL", href: "https://opendatacommons.org/licenses/odbl/" },
    { label: "OpenSkiMap", href: "https://openskimap.org" },
  ],
} as const;
