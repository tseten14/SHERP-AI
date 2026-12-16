extends RefCounted
# The navigation mesh is a walkability envelope, elevated above rendered
# asphalt and paving. Keep collision and routing on that envelope. Only the
# visual child follows the pavement and the weight transfer between shoes.

# Measured over both planted phases of all five one-second Tevy walk loops.
const STRIDE_METRES = 1.30
var stride: float
var skeleton: Skeleton3D
var markers := []
var ground_point := Vector3.ZERO
var ground_normal := Vector3.UP
var grounded := false
var height := 0.
var query := PhysicsRayQueryParameters3D.new()


func _init(rig: Node3D):
	stride = STRIDE_METRES * rig.scale.z
	query.collision_mask = 1
	skeleton = rig.find_children("*", "Skeleton3D", true, false)[0]
	# A marker on the heel and one on the front of each shoe, in bone-local
	# space. An ankle alone rises too early during toe-off.
	for side in ["L", "R"]:
		for name in ["foot_", "toe_"]:
			var id = skeleton.find_bone(name + side)
			if id < 0:
				continue
			var rest = skeleton.get_bone_global_rest(id)
			var sole = rest.origin
			sole.y = 0.
			sole.z += -.054 if name == "foot_" else .046
			markers.append([id, rest.affine_inverse() * sole])


func support():
	if markers.is_empty():
		return 0.
	var lowest := INF
	var basis = skeleton.global_transform.basis
	for marker in markers:
		var point = skeleton.get_bone_global_pose(marker[0]) * marker[1]
		lowest = minf(lowest, ground_normal.dot(basis * point))
	return clampf(-lowest / ground_normal.y, -.04, .065)


func align_to_ground(actor: Dictionary, dt: float, range_sq: float):
	var body: Node3D = actor.node
	var rig: Node3D = actor.rig
	var p := body.global_position
	var snap = dt == 0. or (grounded and p.distance_squared_to(ground_point) > 1.)
	# Sample the static city only. Ignore roofs and near-vertical faces.
	# Stagger the short pavement probes on the existing pose clock.
	var every := 3 if range_sq < 576. else (8 if range_sq < 2704. else 16)
	if snap or actor.pose_tick % every == 0:
		# Start the weight transfer just before a curb. A 10 cm step
		# takes about six physics ticks to climb at the vertical speed cap.
		var probe := p
		if actor.walking and not snap:
			probe += body.global_basis.z * actor.speed * .065
		query.from = probe + Vector3.UP * .22
		query.to = probe - Vector3.UP * .72
		var hit = body.get_world_3d().direct_space_state.intersect_ray(query)
		if not hit.is_empty() and hit.normal.y > .78:
			snap = snap or not grounded
			ground_normal = hit.normal
			ground_point = hit.position
			grounded = true
		elif snap:
			grounded = false
	if not grounded:
		rig.position.y = 0.
		return
	# Project the contact plane between casts. The toe follows the grade
	# while moving uphill, without tipping the torso with the road normal.
	var plane = p.y - ground_normal.dot(p - ground_point) / ground_normal.y
	var influence = 1. - smoothstep(24., 44., sqrt(range_sq))
	var lift = support() * influence if influence > 0 else 0.
	var target = plane + lift
	height = target if snap else move_toward(height, target, 1.1 * dt)
	rig.position.y = height - p.y
