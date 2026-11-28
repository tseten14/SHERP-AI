-- Use psql -v tile_role=<existing dedicated read role>.
GRANT USAGE ON SCHEMA ann_arbor TO :"tile_role";
GRANT SELECT (revision) ON ann_arbor.active_release TO :"tile_role";
GRANT SELECT (revision, id, source, source_id, geom, properties)
  ON ann_arbor.buildings, ann_arbor.building_parts, ann_arbor.roads,
  ann_arbor.lanes, ann_arbor.sidewalks, ann_arbor.crossings,
  ann_arbor.signals, ann_arbor.signs, ann_arbor.street_lights, ann_arbor.poles,
  ann_arbor.hydrants, ann_arbor.trees, ann_arbor.poi_shops,
  ann_arbor.transit_stops, ann_arbor.parks, ann_arbor.water,
  ann_arbor.parking, ann_arbor.barriers, ann_arbor.tile_inventory TO :"tile_role";
GRANT EXECUTE ON FUNCTION ann_arbor.building_tiles(integer, integer, integer)
  TO :"tile_role";
GRANT EXECUTE ON FUNCTION ann_arbor.inventory_tiles(integer, integer, integer)
  TO :"tile_role";
