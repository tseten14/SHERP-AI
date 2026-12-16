extends RefCounted

var file_path = "user://free-roam.cfg"
const VEHICLES = ["sedan", "suv", "pickup"]
const GRAPHICS = ["auto", "low", "medium", "high", "ultra", "cinematic"]
const BUSES = ["Master", "Vehicle", "Environment", "Effects"]
const DEFAULT_KEYS = {
	"accelerate": KEY_W,
	"brake": KEY_S,
	"left": KEY_A,
	"right": KEY_D,
	"handbrake": KEY_SPACE,
	"horn": KEY_H
}
const RESERVED = [
	KEY_ESCAPE,
	KEY_C,
	KEY_R,
	KEY_L,
	KEY_M,
	KEY_F,
	KEY_F1,
	KEY_F3,
	KEY_F11,
	KEY_BRACKETLEFT,
	KEY_BRACKETRIGHT,
	KEY_UP,
	KEY_DOWN,
	KEY_LEFT,
	KEY_RIGHT
]
var controls = DEFAULT_KEYS.duplicate()
var vehicle = 0
var graphics = -1
var camera = 0
var weather = 0
var traffic = 8
var volume = {}


func _init():
	for bus in BUSES:
		volume[bus] = 0.


func valid_key(code):
	return (
		code is int
		and code > 0
		and code <= KEY_SPECIAL + 65535
		and code not in RESERVED
		and OS.get_keycode_string(code) != ""
	)


func restore(source):
	# Older builds saved zero-based integers for models and graphics.
	# Automatic graphics uses -1 so the existing preset numbers stay valid.
	for key in ["vehicle", "graphics", "camera", "weather", "traffic"]:
		var value = source.get_value("game", key, get(key))
		if not value is int:
			continue
		match key:
			"vehicle":
				if value >= 0 and value < VEHICLES.size():
					vehicle = value
			"graphics":
				if value >= -1 and value < GRAPHICS.size() - 1:
					graphics = value
			"camera", "weather":
				if value >= 0 and value < (5 if key == "camera" else 11):
					set(key, value)
			"traffic":
				if value in [4, 8, 16]:
					traffic = value
	for bus in BUSES:
		var db = source.get_value("audio", bus, 0.)
		if (db is float or db is int) and is_finite(db):
			volume[bus] = clampf(db, -30., 0.)
	var assigned = {}
	for action in DEFAULT_KEYS:
		var code = source.get_value("keys", action, DEFAULT_KEYS[action])
		if not valid_key(code) or code in assigned.values():
			return
		assigned[action] = code
	controls = assigned


func read_file():
	var source = ConfigFile.new()
	if source.load(file_path) == OK:
		restore(source)


func apply_launch(args):
	for arg in args:
		if arg.begins_with("--vehicle="):
			var selection = VEHICLES.find(arg.trim_prefix("--vehicle="))
			if selection >= 0:
				vehicle = selection
		if arg.begins_with("--graphics="):
			var selection = GRAPHICS.find(arg.trim_prefix("--graphics="))
			if selection >= 0:
				graphics = selection - 1


static func automatic_graphics(adapter, driver, player):
	if not adapter.contains("Apple M"):
		return 1
	return 4 if player and driver == "metal" else 2


func effective_graphics(player = false):
	if graphics >= 0:
		return graphics
	return automatic_graphics(
		RenderingServer.get_video_adapter_name(),
		RenderingServer.get_current_rendering_driver_name(),
		player
	)


func save_file():
	var config = ConfigFile.new()
	for key in ["vehicle", "graphics", "camera", "weather", "traffic"]:
		config.set_value("game", key, get(key))
	for bus in BUSES:
		config.set_value("audio", bus, volume[bus])
	for action in controls:
		config.set_value("keys", action, controls[action])
	var target = ProjectSettings.globalize_path(file_path)
	var pending = target + ".%d.tmp" % OS.get_process_id()
	if config.save(pending) != OK or DirAccess.rename_absolute(pending, target) != OK:
		push_warning("Could not save the local Free Roam preferences.")
		return false
	return true
