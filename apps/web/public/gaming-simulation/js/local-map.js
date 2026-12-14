// Local map sources stay available when the global basemap is unreachable.
import { fromMerc } from './geo.js';

function layers(source, extra = {}) {
  const base = { source, ...extra };
  const is = name => ['==', ['get', 'class'], name];
  const path = ['in', ['get', 'subclass'], ['literal', ['path', 'steps', 'footway', 'sidewalk', 'crossing', 'cycleway']]];
  const width = (thin, wide) => ['interpolate', ['exponential', 2], ['zoom'], 14, thin, 19, wide];
  return [
    { ...base, id: source + '-ground', type: 'fill', filter: ['all', is('ground'), ['==', ['geometry-type'], 'Polygon']],
      paint: { 'fill-color': ['match', ['get', 'subclass'], 'water', '#366a92',
        ['park', 'wood', 'grass', 'forest', 'garden', 'pitch'], '#275849', '#283e50'] } },
    { ...base, id: source + '-streets', type: 'line', filter: ['all', is('ground'), ['==', ['geometry-type'], 'LineString'], ['!', path]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#869eab', 'line-width': width(2, 54) } },
    { ...base, id: source + '-paths', type: 'line', filter: ['all', is('ground'), path],
      paint: { 'line-color': '#b9cdbd', 'line-width': width(0.4, 11) } },
    { ...base, id: source + '-buildings', type: 'fill', filter: is('buildings'),
      paint: { 'fill-color': '#48627b', 'fill-outline-color': '#7292ac' } },
  ];
}

export function localStyle() {
  const attribution = '© OpenStreetMap contributors · <a href="/map-licenses/credits.html">Map credits</a>';
  return {
    version: 8,
    sources: {
      davis: { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution },
      arbor: { type: 'vector', tiles: [location.origin + '/api/map/city/tiles/{z}/{x}/{y}'],
        minzoom: 13, maxzoom: 16, bounds: [-83.84, 42.22, -83.66, 42.34], attribution },
    },
    layers: [
      { id: 'local', type: 'background', paint: { 'background-color': '#1e2f43' } },
      ...layers('davis'), ...layers('arbor', { 'source-layer': 'objects' }),
    ],
  };
}

// Project the bundled Davis street tile into the GeoJSON map layer.
export async function loadDavis(map) {
  const response = await fetch('data/detail/14/2651/6288.json');
  if (!response.ok) return;
  const { extent, buildings, areas, roads } = await response.json();
  const project = ([x, y]) => fromMerc((2651 + x / extent) / 16384, (6288 + y / extent) / 16384).reverse();
  const features = [];
  function add(kind, subclass, type, coordinates) {
    features.push({ type: 'Feature', properties: { class: kind, subclass }, geometry: { type, coordinates } });
  }
  function ring(points) {
    const coords = points.map(project);
    return [...coords, coords[0]];
  }
  for (const b of buildings) add('buildings', b.t, 'Polygon', [ring(b.o), ...(b.i || []).map(ring)]);
  for (const a of areas) add('ground', a.k, 'Polygon', [ring(a.o), ...(a.i || []).map(ring)]);
  for (const r of roads) add('ground', r.t, 'LineString', r.p.map(project));
  map.getSource('davis')?.setData({ type: 'FeatureCollection', features });
}
