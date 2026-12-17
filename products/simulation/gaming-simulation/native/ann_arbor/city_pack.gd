extends RefCounted
const PREFIX = "res://sherpai_ann_arbor/"

static func mount(directory, manifest):
	if not manifest.has("cityPack"): return true
	var name = str(manifest.cityPack)
	if name != name.get_file() or not name.begins_with("city-") or not name.ends_with(".pck"): return false
	return ProjectSettings.load_resource_pack(directory.path_join("native").path_join(name),false)

static func asset(directory, manifest, filename):
	if manifest.has("cityPack"): return PREFIX + filename
	return directory.path_join("native").path_join(filename)
