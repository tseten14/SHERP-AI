extends RefCounted

# Synthetic fixture grid in UTM zone 17N. Local +X is east and -Z is north.
const ORIGIN_EAST_M = 500000
const ORIGIN_NORTH_M = 4600000
const WIDTH_M = 64
const LENGTH_M = 32
const COUNT = 12

static func root_path() -> String:
	var custom := OS.get_environment("SHERPAI_GAME_DATA")
	if custom.is_absolute_path():
		return custom
	return OS.get_environment("HOME").path_join("Library/Application Support/SherpAI/Gaming Simulation")

static func grid_cell(local_x: float, local_z: float) -> Vector2i:
	return Vector2i(floori((local_x + WIDTH_M * .5) / WIDTH_M), floori((-local_z + LENGTH_M * .5) / LENGTH_M))

static func chunk_path(index: int) -> String:
	var north := ORIGIN_NORTH_M + index * LENGTH_M
	return root_path().path_join("fixture-v1/chunks/17N_%d_%d.scn" % [ORIGIN_EAST_M, north])
