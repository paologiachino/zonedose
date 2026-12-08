// MapLibre's worker, imported as text (`with { loader: 'text' }`) by the track map
declare module 'maplibre-gl/dist/maplibre-gl-worker.mjs' {
  const source: string;
  export default source;
}
