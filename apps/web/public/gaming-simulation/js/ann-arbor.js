// The shared city archive returns WGS84 geometries. Reproject once per z14
// tile, then let the normal chunk clipping and collision code handle seams.
import { identifyLandmark, burtonHeight } from '/map-runtime/campus-landmarks.mjs';
import { fromMerc, toMerc } from './geo.js';

const objects = new Map([
  ['street_lamp', 'lamp'], ['bench', 'bench'], ['bicycle_parking', 'bikerack'],
  ['fire_hydrant', 'hydrant'], ['waste_basket', 'bin'],
]);
const surfaces = new Map([
  ['grass', 'grass'], ['park', 'grass'], ['garden', 'grass'], ['meadow', 'grass'],
  ['forest', 'wood'], ['wood', 'wood'], ['water', 'water'], ['riverbank', 'water'],
  ['parking', 'parking'], ['pedestrian', 'plaza'], ['pitch', 'pitch'], ['playground', 'playground'],
]);
const paths = new Set(['path', 'steps', 'footway', 'pedestrian', 'cycleway', 'sidewalk', 'crossing', 'track']);
const extent = 8192;

// PostGIS returns a tag object. The bundled archive stores the same tags as JSON.
function readTags(value) {
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return {}; }
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

export function localCenter(z, x, y) {
  if (z !== 14) return;
  const [lat, lon] = fromMerc((x + 0.5) / 2 ** z, (y + 0.5) / 2 ** z);
  // A tile here is about 1.81 km wide. A 1 km radius query includes its
  // full square with a margin for buildings and roads across the boundary.
  if (lat >= 42.225 && lat <= 42.332 && lon >= -83.832 && lon <= -83.666) return [lon, lat];
}

export async function localTile(center, z, x, y, data, category) {
  const response = await fetch('/api/realworld/world?radius=1000&center=' + center.join(','), {
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('City archive unavailable');
  const { features } = await response.json();
  if (!features?.length) return null;
  const project = ([lon, lat]) => {
    const [u, v] = toMerc(lat, lon);
    return [(u * 2 ** z - x) * extent, (v * 2 ** z - y) * extent];
  };
  data.extent = extent;
  data.source = 'ann-arbor';
  for (const feature of features) {
    const { properties: p, geometry: g } = feature;
    const t = p.subclass || '', tags = readTags(p.tags), n = p.name || tags.name;
    // Building styles and procedural details need a numeric, stable seed.
    let id = 2166136261;
    for (const c of String(p.id)) id = Math.imul(id ^ c.charCodeAt(0), 16777619) >>> 0;
    if (g.type === 'Point') {
      const [x, z] = project(g.coordinates);
      if (p.class === 'greenery' && t === 'tree') {
        data.trees.push([x, z, tags.leaf_type === 'needleleaved' ? 2 : 1, Number(tags.height) || 0]);
      } else if (objects.has(t)) {
        data.props.push({ x, z, k: objects.get(t) });
      } else if (n && (p.class === 'places' || p.class === 'heritage')) {
        data.pois.push({ id: p.id, n, x, z, c: category[t] || 'culture', k: t.replaceAll('_', ' ') });
      }
    } else if (g.type === 'Polygon' || g.type === 'MultiPolygon') {
      for (const rings of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
        if (!rings[0]?.length) continue;
        const o = rings[0].map(project), i = rings.slice(1).map(r => r.map(project));
        if (p.class === 'buildings') {
          // Building parts supply the walls for these parent outlines.
          if (p.outline_only === true || p.outline_only === 'true') continue;
          const landmark = identifyLandmark(feature);
          const h = landmark === 'Burton Memorial Tower' ? burtonHeight : Number.parseFloat(p.height_m ?? tags.height);
          const l = Number.parseInt(tags['building:levels'], 10);
          data.buildings.push({ id, o, i, n, landmark, t: tags.building || t, a: tags.amenity,
            h: h > 0 && h < 400 ? h : undefined, l: l > 0 && l < 100 ? l : undefined,
            mh: Number(p.base_m ?? tags.min_height) || 0, c: tags['building:colour'] });
        } else if (surfaces.has(t)) {
          data.areas.push({ o, i, n, k: surfaces.get(t), le: t });
        }
      }
    } else if ((g.type === 'LineString' || g.type === 'MultiLineString') &&
               p.class === 'ground' && (p.drive || paths.has(t))) {
      for (const line of g.type === 'LineString' ? [g.coordinates] : g.coordinates) {
        if (line.length < 2) continue;
        const points = line.map(project);
        const fw = t === 'sidewalk' || t === 'crossing' ? t : tags.footway;
        const oneway = String(tags.oneway ?? p.oneway ?? '');
        if (oneway === '-1') points.reverse();
        const lanes = Number(tags.lanes ?? p.lanes);
        data.roads.push({ id, n, p: points, fw, t: fw ? 'footway' : t,
          ow: ['yes', '1', '-1', 'true'].includes(oneway) || (!oneway && tags.junction === 'roundabout'),
          ln: Number.isInteger(lanes) && lanes >= 1 && lanes <= 10 ? lanes : undefined, w: Number(tags.width) || undefined,
          sv: tags.service, tu: tags.tunnel === 'yes', br: tags.bridge === 'yes', ly: Number(tags.layer) || 0 });
      }
    }
  }
  return data.roads.length || data.buildings.length ? data : null;
}
