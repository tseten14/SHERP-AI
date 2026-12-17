"""Project pixel-space polygons into geographic coordinates."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable

import geopandas as gpd
import numpy as np
from rasterio.transform import Affine
from shapely.geometry import Polygon, mapping
from shapely.geometry.base import BaseGeometry
from shapely.ops import transform


@dataclass(frozen=True)
class GeorefBounds:
    """WGS84 bounds of a north-up Web Mercator viewport."""

    west: float
    south: float
    east: float
    north: float
    image_width: int
    image_height: int

    def to_affine(self) -> Affine:
        """Transform screenshot pixel edges into EPSG:3857 meters."""
        if not (-180 <= self.west < self.east <= 180 and
                -85.051129 <= self.south < self.north <= 85.051129 and
                self.image_width > 0 and self.image_height > 0):
            raise ValueError("Invalid extent for a Web Mercator map capture")
        radius = 6378137
        west, east = np.radians([self.west, self.east]) * radius
        south, north = np.arcsinh(np.tan(np.radians([self.south, self.north]))) * radius
        return Affine.translation(west, north) * Affine.scale(
            (east - west) / self.image_width, (south - north) / self.image_height)


def read_raster_georef(image_path: str) -> tuple[Affine, str | None]:
    """
    Read the affine transform and CRS from a georeferenced raster.

    Returns:
        (transform, crs_wkt_or_epsg_string). CRS may be None for non-georeferenced files.
    """
    import rasterio

    with rasterio.open(image_path) as dataset:
        return dataset.transform, dataset.crs.to_string() if dataset.crs else None


def _transform_polygon_pixels_to_wgs84(
    polygon: Polygon,
    pixel_transform: Affine,
    source_crs: str | None,
) -> Polygon:
    """Map a pixel polygon through affine transform and reproject to EPSG:4326."""

    def _pixel_to_geo(x: float, y: float, z: float | None = None) -> tuple[float, float]:
        return pixel_transform * (np.asarray(x), np.asarray(y))

    geo_poly = transform(_pixel_to_geo, polygon)
    if source_crs and source_crs.upper() not in {"EPSG:4326", "OGC:CRS84"}:
        gdf = gpd.GeoDataFrame(geometry=[geo_poly], crs=source_crs)
        gdf = gdf.to_crs(epsg=4326)
        geom = gdf.geometry.iloc[0]
        if isinstance(geom, BaseGeometry):
            return geom  # type: ignore[return-value]
    return geo_poly


def pixel_polygons_to_geodataframe(
    polygons: Iterable[Polygon],
    *,
    pixel_transform: Affine,
    source_crs: str | None = None,
    properties: Iterable[dict] | None = None,
) -> gpd.GeoDataFrame:
    """
    Convert pixel-space Shapely polygons to a WGS84 GeoDataFrame.

    Args:
        polygons: Footprints in image pixel coordinates (x=col, y=row).
        pixel_transform: Rasterio-style affine from pixel to source CRS coordinates.
        source_crs: CRS of the affine target (required for geographic export).
        properties: Optional per-polygon attribute dicts.

    Returns:
        GeoDataFrame in EPSG:4326. Empty when no polygons are supplied.
    """
    poly_list = list(polygons)
    if not poly_list:
        return gpd.GeoDataFrame(
            columns=["id", "label", "confidence", "geometry"],
            geometry="geometry",
            crs="EPSG:4326",
        )

    if not source_crs:
        raise ValueError("A source coordinate reference system is required")
    props = list(properties) if properties is not None else [{} for _ in poly_list]
    if len(props) != len(poly_list):
        raise ValueError("properties length must match polygons length")

    src_crs = source_crs
    geoms = [
        _transform_polygon_pixels_to_wgs84(poly, pixel_transform, src_crs)
        for poly in poly_list
    ]
    gdf = gpd.GeoDataFrame(props, geometry=geoms, crs="EPSG:4326")
    return gdf


def bounds_to_geodataframe(
    polygons: Iterable[Polygon],
    bounds: GeorefBounds,
    properties: Iterable[dict] | None = None,
) -> gpd.GeoDataFrame:
    """Convenience wrapper using Web Mercator viewport georeferencing."""
    return pixel_polygons_to_geodataframe(
        polygons,
        pixel_transform=bounds.to_affine(),
        source_crs="EPSG:3857",
        properties=properties,
    )


def geodataframe_to_geojson_dict(gdf: gpd.GeoDataFrame) -> dict:
    """Serialize a GeoDataFrame to a GeoJSON FeatureCollection dict."""
    if gdf.empty:
        return {"type": "FeatureCollection", "features": []}
    working = gdf.to_crs(epsg=4326) if gdf.crs else gdf.set_crs(epsg=4326)
    features = []
    for idx, row in working.iterrows():
        props = {k: v for k, v in row.items() if k != "geometry"}
        for key, value in list(props.items()):
            if isinstance(value, (np.floating, np.integer)):
                props[key] = value.item()
        features.append(
            {
                "type": "Feature",
                "id": str(props.get("id", idx)),
                "geometry": mapping(row.geometry),
                "properties": props,
            }
        )
    return {"type": "FeatureCollection", "features": features}
