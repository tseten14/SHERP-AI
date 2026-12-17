extends Node

# Only the signed-in local launcher can supply this one-session connection.
# The browser receives the same scene and pause UI as the Metal window.
const SIZE = Vector2i(1280, 720)
const KEYS = {
	"ArrowUp": KEY_UP, "ArrowDown": KEY_DOWN, "ArrowLeft": KEY_LEFT, "ArrowRight": KEY_RIGHT,
	"Escape": KEY_ESCAPE, "Enter": KEY_ENTER, "Tab": KEY_TAB, "Space": KEY_SPACE,
	"BracketLeft": KEY_BRACKETLEFT, "BracketRight": KEY_BRACKETRIGHT, "F1": KEY_F1,
	"F3": KEY_F3, "Backspace": KEY_BACKSPACE, "ShiftLeft": KEY_SHIFT,
}
var peer = StreamPeerTCP.new()
var draws = 0
var connected = false
var inbox = ""
var keys = {}
var pointer = Vector2.ZERO
var pressed = false
var redraw = 0
var pause_when_ready = false
var last_frame = 0
var outgoing = PackedByteArray()
var offset = 0
var task = -1
var encoded = PackedByteArray()
var measure = OS.get_environment("SHERPAI_WEB_FPS") == "1"
var sample_start = 0
var sampled = 0
var automatic_draws = 0
var draw_us = 0
var readback_us = 0
var encode_us = 0
var last_encode_us = 0
var qa_motion = OS.get_environment("SHERPAI_WEB_QA") == "1"
@onready var game = get_parent()


func prepare(window):
	window.unfocusable = true
	window.mode = Window.MODE_MINIMIZED
	window.content_scale_size = SIZE
	window.content_scale_mode = Window.CONTENT_SCALE_MODE_VIEWPORT
	window.content_scale_aspect = Window.CONTENT_SCALE_ASPECT_KEEP


func _ready():
	process_mode = Node.PROCESS_MODE_ALWAYS
	# Consume the completed scene before the next camera and HUD update.
	process_priority = -100
	peer.big_endian = true
	var port = OS.get_environment("SHERPAI_GAME_PORT").to_int()
	if port < 1 or port > 65535 or peer.connect_to_host("127.0.0.1", port) != OK:
		game.shutdown(1)


func key_event(name, down):
	var code = KEYS.get(name, 0)
	if name.length() == 4 and name.begins_with("Key"):
		code = name.unicode_at(3)
	elif name.length() == 6 and name.begins_with("Digit"):
		code = name.unicode_at(5)
	if not code or keys.has(name) == down:
		return
	if down:
		keys[name] = true
	else:
		keys.erase(name)
	var event = InputEventKey.new()
	event.keycode = code
	event.physical_keycode = code
	event.pressed = down
	event.shift_pressed = keys.has("ShiftLeft")
	Input.parse_input_event(event)
	Input.flush_buffered_events()


func mouse_event(position, button):
	var event
	if button == -1:
		event = InputEventMouseMotion.new()
		event.relative = position - pointer
	else:
		event = InputEventMouseButton.new()
		event.button_index = MOUSE_BUTTON_LEFT
		pressed = button == 1
		event.pressed = pressed
	pointer = position
	event.position = position
	event.global_position = position
	event.button_mask = MOUSE_BUTTON_MASK_LEFT if pressed else 0
	# Pointer positions already refer to the logical viewport, independent of Retina scaling.
	get_viewport().push_input(event, true)


func command(action):
	redraw = 4
	if not game.playable_reported and action[0] in ["key", "pointer"]:
		return
	match action[0]:
		"key":
			key_event(action[1], action[2])
		"pointer":
			mouse_event(Vector2(action[1], action[2]), int(action[3]))
		"blur", "pause":
			for name in keys.keys():
				key_event(name, false)
			if pressed:
				mouse_event(Vector2(-1, -1), 0)
			if not game.playable_reported:
				pause_when_ready = true
			elif not game.paused:
				game.set_pause(true)
		"mute":
			AudioServer.set_bus_mute(0, action[1])
		"exit":
			game.shutdown()


func receive():
	if peer.poll() != OK:
		return false
	if peer.get_status() == StreamPeerTCP.STATUS_CONNECTING:
		return Time.get_ticks_msec() < 10000
	if peer.get_status() != StreamPeerTCP.STATUS_CONNECTED:
		return false
	if not connected:
		peer.set_no_delay(true)
		var secret = OS.get_environment("SHERPAI_GAME_SECRET").to_ascii_buffer()
		if secret.size() != 64 or peer.put_data(secret) != OK:
			return false
		connected = true
	var count = peer.get_available_bytes()
	if count > 65536:
		return false
	if count > 0:
		inbox += peer.get_string(count)
		var end = inbox.find("\n")
		while end >= 0:
			var batch = JSON.parse_string(inbox.left(end))
			if not batch is Array:
				return false
			for action in batch:
				command(action)
			inbox = inbox.substr(end + 1)
			end = inbox.find("\n")
	return inbox.length() < 8192


func encode(image):
	# Only the worker touches this detached CPU image. Publish after wait_for_task_completion.
	var started = Time.get_ticks_usec() if measure else 0
	var jpeg = image.save_jpg_to_buffer(.91)
	var packet = StreamPeerBuffer.new()
	packet.big_endian = true
	packet.put_u32(jpeg.size())
	packet.put_data(jpeg)
	encoded = packet.data_array
	if measure:
		last_encode_us = Time.get_ticks_usec() - started


func record_sample(started, rendered, copied):
	if not sample_start:
		sample_start = started
	draw_us += rendered - started
	readback_us += copied - rendered
	encode_us += last_encode_us
	sampled += 1
	if copied - sample_start >= 1000000:
		var divisor = sampled * 1000.
		print("WEB_FRAME_STATS ", JSON.stringify({
			"frames": sampled, "elapsedMs": (copied - sample_start) * .001,
			"drawMs": draw_us / divisor, "readbackMs": readback_us / divisor,
			"jpegMs": encode_us / divisor, "automaticDraws": automatic_draws
		}))
		sample_start = copied
		sampled = 0
		automatic_draws = 0
		draw_us = 0
		readback_us = 0
		encode_us = 0


# Only the main thread touches the socket. Never replace a partial packet.
func flush_frame():
	if task >= 0 and WorkerThreadPool.is_task_completed(task):
		WorkerThreadPool.wait_for_task_completion(task)
		task = -1
		outgoing = encoded
		encoded = PackedByteArray()
		offset = 0
	if offset < outgoing.size():
		var result = peer.put_partial_data(outgoing if offset == 0 else outgoing.slice(offset))
		if result[0] != OK:
			game.shutdown(1)
			return false
		offset += result[1]
	return offset == outgoing.size()


func _process(_dt):
	if game.closing:
		return
	if not receive():
		game.shutdown(1)
		return
	if not connected or game.closing:
		return
	if game.playable_reported and pause_when_ready:
		pause_when_ready = false
		game.set_pause(true)
	if not flush_frame():
		return
	if game.paused and redraw == 0 and Time.get_ticks_msec() - last_frame < 1000:
		return
	redraw = maxi(0, redraw - 1)
	var started = Time.get_ticks_usec() if measure else 0
	if game.draw_offscreen() and measure:
		automatic_draws += 1
	draws += 1
	if not game.playable_reported:
		return
	if qa_motion and absf(game.car.speed) > 2.:
		print("WEB_DRIVE_MOVING")
		qa_motion = false
	last_frame = Time.get_ticks_msec()
	var rendered = Time.get_ticks_usec() if measure else 0
	var image = get_viewport().get_texture().get_image()
	# Overlap the previous JPEG with this draw and Metal readback. Keep at
	# most one encoder job and one packet. If either is late, skip this
	# image instead of blocking input or accumulating stale frames.
	var copied = Time.get_ticks_usec() if measure else 0
	if not flush_frame() or task >= 0:
		return
	if measure:
		record_sample(started, rendered, copied)
	task = WorkerThreadPool.add_task(encode.bind(image))


func _exit_tree():
	if task >= 0:
		WorkerThreadPool.wait_for_task_completion(task)
	peer.disconnect_from_host()
