extends Control
# Match the local launcher hero and packages/tokens. Keep all artwork local to
# this script so the standalone game needs neither an asset import nor a browser.
const Preferences = preload("res://free_roam/preferences.gd")
const ICONS = {
	"play": "M8 4.5v15l12-7.5z",
	"exit": "M10 4H4v16h6M9 12h12m-5-5 5 5-5 5",
	"expand": "M14 4h6v6m0-6-7 7M10 20H4v-6m0 6 7-7",
	"keyboard": "M3 5h18v14H3z M6 9h.5 M10 9h.5 M14 9h.5 M18 9h.5 M6 12h.5 M10 12h.5 M14 12h.5 M18 12h.5 M8 15h8",
	"clear": "M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
	"rain": "M5 15A4 4 0 0 1 6 7a6 6 0 0 1 11 1 3.5 3.5 0 0 1 2 7M9 14l-2 5m6-4-2 6m6-7-2 5",
	"previous": "m15 5-7 7 7 7",
	"next": "m9 5 7 7-7 7",
	"reset": "M3 5v6h6M4 10a8 8 0 1 1 1 7"
}
const WIDTH = 480
const HALF = 234
var light = OS.get_environment("SHERPAI_GAME_THEME") == "light"
var ink = Color("#192430") if light else Color.WHITE
var muted = Color("#4b5968") if light else Color("#b9cad7")
var accent = Color("#8e541a") if light else Color("#f2dfbd")
var edge = Color("#1924303b") if light else Color("#ffffff54")
var field = Color("#fffffff5") if light else Color("#101820ed")
var hover = Color("#e3eefa") if light else Color("#26394c")
var focus = Color("#936019") if light else Color("#f4ba69")
var choices = Control.new()
var game
var icons = {}
var key_labels = {}
var fade = GradientTexture2D.new()
var hidden_hud = []
var body = SystemFont.new()
var bold = SystemFont.new()
var mono = SystemFont.new()


func _ready():
	game = get_parent()
	process_mode = Node.PROCESS_MODE_ALWAYS
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	body.font_names = PackedStringArray(["Avenir Next", "Avenir"])
	body.font_weight = 500
	bold.font_names = body.font_names
	bold.font_weight = 650
	mono.font_names = PackedStringArray(["SF Mono", "Menlo", "monospace"])
	theme = Theme.new()
	theme.default_font = bold
	theme.default_font_size = 16
	fade.gradient = Gradient.new()
	fade.width = 512
	fade.height = 1
	fade.fill_from = Vector2.ZERO
	fade.fill_to = Vector2.RIGHT
	add_child(choices)
	resized.connect(layout)
	hide()


func _input(event):
	# The project maps the D-pad to focus navigation but ui_accept only
	# includes keyboard actions. Keep gamepad handling local to this menu.
	if not visible or not event is InputEventJoypadButton or not event.pressed:
		return
	if event.button_index == JOY_BUTTON_A:
		var selected = get_viewport().gui_get_focus_owner()
		if selected is Button and selected.get_parent() == choices:
			get_viewport().set_input_as_handled()
			selected.pressed.emit()
	elif event.button_index == JOY_BUTTON_B:
		get_viewport().set_input_as_handled()
		if game.binding:
			controls(game.binding.capitalize())
		elif not key_labels.is_empty():
			roam("Audio and controls")
		else:
			game.set_pause(false)


func layout():
	# Make Retina and web views share a single coordinate system, including
	# hit targets. Keep the car visible to the right on wide displays.
	var factor = minf(size.y / 570., size.x / 880.)
	if factor > 1.:
		factor = maxf(1., minf(size.y / 720., size.x / 1152.))
	choices.scale = Vector2.ONE * factor
	choices.position = Vector2(size.x * .05, (size.y - choices.size.y * factor) / 2.).round()
	var end = (choices.position.x + WIDTH * factor) / maxf(size.x, 1.)
	var tint = Color("#f4f6f8") if light else Color("#070d13")
	fade.gradient.offsets = PackedFloat32Array([0., end, minf(end + .15, 1.), 1.])
	fade.gradient.colors = PackedColorArray(
		[Color(tint, .99), Color(tint, .83), Color(tint, .05), Color(tint, .02)]
	)
	queue_redraw()


func _draw():
	draw_texture_rect(fade, Rect2(Vector2.ZERO, size), false)


func icon(key):
	if not icons.has(key):
		var image = Image.new()
		var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24"><path fill="%s" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="%s"/></svg>'
		image.load_svg_from_string(svg % ["white" if key == "play" else "none", ICONS[key]], 3.)
		image.generate_mipmaps()
		icons[key] = ImageTexture.create_from_image(image)
	return icons[key]


func box(fill, border, weight, caption = false):
	var style = StyleBoxFlat.new()
	style.bg_color = fill
	style.border_color = border
	style.set_border_width_all(weight)
	style.set_corner_radius_all(6)
	style.set_content_margin_all(0)
	if caption:
		style.content_margin_left = 15
		style.content_margin_bottom = 22
	return style


func label(parent, text, bounds, font, height, color):
	var item = Label.new()
	item.text = text
	item.mouse_filter = Control.MOUSE_FILTER_IGNORE
	item.add_theme_color_override("font_color", color)
	item.add_theme_font_override("font", font)
	item.add_theme_font_size_override("font_size", height)
	item.position = bounds.position
	item.size = bounds.size
	item.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	item.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	parent.add_child(item)
	return item


func heading(title, description, height):
	key_labels.clear()
	for child in choices.get_children():
		choices.remove_child(child)
		child.queue_free()
	choices.size = Vector2(WIDTH, height)
	layout()
	var line = ColorRect.new()
	line.color = Color("#ebac58")
	line.position = Vector2(0, 9)
	line.size = Vector2(31, 2)
	choices.add_child(line)
	var tracking = FontVariation.new()
	tracking.base_font = mono
	tracking.spacing_glyph = 2
	label(choices, "ANN ARBOR, MICHIGAN", Rect2(44, 0, 380, 20), tracking, 12, accent)
	label(choices, title, Rect2(-2, 19, WIDTH, 65), bold, 45, ink)
	label(choices, description, Rect2(0, 82, WIDTH, 26), body, 17, ink)


func button(title, fn, bounds, symbol = "", kind = "secondary", parent = choices):
	var b = Button.new()
	b.text = title
	b.position = bounds.position
	b.size = bounds.size
	b.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	if fn.is_valid():
		b.pressed.connect(fn)
	var primary = kind == "primary"
	var plain = kind == "plain"
	var caption = kind == "setting"
	var text_color = Color.WHITE if primary else (muted if caption else ink)
	var normal = Color("#1767bf") if primary else (Color.TRANSPARENT if plain else field)
	var border = Color("#4289d6") if primary else edge
	var over = Color("#164e86") if primary else hover
	b.add_theme_stylebox_override("normal", box(normal, border, 0 if plain else 1, caption))
	b.add_theme_stylebox_override("hover", box(over, border, 0 if plain else 1, caption))
	b.add_theme_stylebox_override("pressed", box(over, focus, 1, caption))
	var ring = box(Color.TRANSPARENT, focus, 2)
	ring.set_expand_margin_all(3)
	b.add_theme_stylebox_override("focus", ring)
	for suffix in ["color", "hover_color", "focus_color", "pressed_color", "hover_pressed_color"]:
		b.add_theme_color_override("font_" + suffix, text_color)
		b.add_theme_color_override("icon_normal_color" if suffix == "color" else "icon_" + suffix, text_color)
	if caption:
		b.alignment = HORIZONTAL_ALIGNMENT_LEFT
		b.add_theme_font_size_override("font_size", 13)
		b.add_theme_font_override("font", body)
	if symbol:
		if title:
			for state in ["normal", "hover", "pressed"]:
				var style = b.get_theme_stylebox(state)
				style.content_margin_left = 16
				style.content_margin_right = 16
		else:
			b.icon_alignment = HORIZONTAL_ALIGNMENT_CENTER
		b.icon = icon(symbol)
		b.add_theme_constant_override("icon_max_width", 18)
		b.add_theme_constant_override("h_separation", 8)
		b.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
	parent.add_child(b)
	return b


func setting(title, value, cell, change = Callable()):
	# The row advances on click, Enter and controller A. The smaller left
	# chevron lets the pointer reverse without adding another tab stop.
	var x = 246 if cell.x else 0
	var advance = change.bind(1) if change.is_valid() else change
	var row = button(title, advance, Rect2(x, cell.y, HALF, 58), "", "setting")
	var width = 145 if change.is_valid() else HALF - 30
	var current = label(row, value, Rect2(15, 26, width, 26), bold, 17, ink)
	row.accessibility_description = value
	if change.is_valid():
		for i in 2:
			var step = button(
				"", change.bind(1 if i else -1), Rect2(163 + i * 33, 10, 33, 38),
				"next" if i else "previous", "plain", row
			)
			step.focus_mode = Control.FOCUS_NONE
			step.accessibility_name = ("Next " if i else "Previous ") + title.to_lower()
	else:
		key_labels[title] = current
	return row


func select_option(title, value, x, y, on_change):
	var change = func(direction):
		on_change.call(direction)
		game.save_preferences()
		roam(title)
	setting(title, value, Vector2(x, y), change)


func select_focus(title):
	if not visible:
		return
	for item in choices.get_children():
		if item is Button and item.text == title:
			item.grab_focus()
			return


func roam(selected = "Resume driving"):
	game.binding = ""
	var prefs = game.preferences
	var street = game.roads.lanes[game.current_lane].street
	var subtitle = "Paused on " + street if street else "Driving paused"
	heading("Free Roam", subtitle, 485 if game.liberty else 384)
	button("Resume driving", game.set_pause.bind(false), Rect2(0, 128, HALF, 48), "play", "primary")
	button("Exit to SherpAI", game.shutdown, Rect2(246, 128, HALF, 48), "exit")
	select_option("Vehicle", ["Sedan", "SUV", "Pickup"][prefs.vehicle], 0, 198,
		func(step):
			prefs.vehicle = posmod(prefs.vehicle + step, game.MODELS.size())
			game.car.setup(game.directory, game.MODELS[prefs.vehicle])
			game.reset_to(game.current_lane)
	)
	var quality = "Automatic" if prefs.graphics < 0 else game.PRESETS[game.preset]
	select_option("Graphics quality", quality, 1, 198,
		func(step):
			prefs.graphics = posmod(prefs.graphics + step + 1, Preferences.GRAPHICS.size()) - 1
			game.set_graphics(game.selected_graphics())
	)
	select_option("Weather", game.WEATHERS[game.weather], 0, 266,
		func(step):
			game.set_weather(posmod(game.weather + step, game.WEATHERS.size()))
			prefs.weather = game.weather
	)
	select_option("Traffic", "%d cars" % game.roads.density, 1, 266,
		func(step):
			var levels = [4, 8, 16]
			prefs.traffic = levels[posmod(levels.find(game.roads.density) + step, levels.size())]
			game.apply_density()
	)
	var footer = 341
	if game.liberty:
		label(choices, "Restart at Main & Liberty", Rect2(0, 343, WIDTH, 27), bold, 16, ink)
		button("Clear", game.start_liberty.bind(0), Rect2(0, 380, HALF, 44), "clear")
		button("Wet dusk", game.start_liberty.bind(10), Rect2(246, 380, HALF, 44), "rain")
		footer += 101
	var width = WIDTH if game.web_player else HALF
	button("Audio and controls", controls, Rect2(0, footer, width, 42), "keyboard", "plain")
	if game.web_player == null:
		button("Fullscreen    F11", game.toggle_fullscreen, Rect2(246, footer, HALF, 42), "expand", "plain")
	label(choices, "Performance and Balanced lower resolution and shadow detail.",
		Rect2(0, footer + 47, WIDTH, 22), body, 14, muted)
	select_focus(selected)


func controls(selected = "Master"):
	game.binding = ""
	heading("Audio and controls", "Select a key to change your driving controls.", 521)
	var prefs = game.preferences
	for index in Preferences.BUSES.size():
		var bus = Preferences.BUSES[index]
		var db = AudioServer.get_bus_volume_db(AudioServer.get_bus_index(bus))
		setting(bus, "%d dB" % roundi(db), Vector2(index % 2, 127 + 68 * floori(index / 2.)),
			func(step):
				var next = -6. * posmod(roundi(-db / 6.) + step, 6)
				AudioServer.set_bus_volume_db(AudioServer.get_bus_index(bus), next)
				prefs.volume[bus] = next
				game.save_preferences()
				controls(bus)
		)
	for index in prefs.controls.size():
		var action = prefs.controls.keys()[index]
		var cell = Vector2(index % 2, 270 + 68 * floori(index / 2.))
		var row = setting(action.capitalize(), OS.get_keycode_string(prefs.controls[action]), cell)
		row.pressed.connect(func():
			controls(action.capitalize())
			game.binding = action
			key_labels[action.capitalize()].text = "Press a key…"
		)
	button("Back", roam.bind("Audio and controls"), Rect2(0, 478, HALF, 42), "previous", "primary")
	button("Reset all settings", game.restore_defaults, Rect2(246, 478, HALF, 42), "reset")
	select_focus(selected)


func reserved_key():
	key_labels[game.binding.capitalize()].text = "In use · Esc to cancel"


func suspend(on):
	if on and not visible:
		for node in [game.hud, game.credits, game.map_panel]:
			if node.visible:
				hidden_hud.append(node)
				node.hide()
	elif not on:
		for node in hidden_hud:
			node.show()
		hidden_hud.clear()
	visible = on
	if on:
		roam()
