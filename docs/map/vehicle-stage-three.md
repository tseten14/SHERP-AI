# Vehicle and driving feel

The Ann Arbor Compact is an original 62,672-byte GLB with a sculpted body, glass, clearcoat paint, tires, rims, and separate lamp and wheel nodes. The rig uses metres with +Y forward and +Z up. The same renderer draws the procedural fallback immediately, then swaps in the asset when it loads. Both models use the current vehicle pose, signed travel, steering, acceleration, and turn intent. A soft ground shadow anchors the vehicle. [Asset license](../../apps/web/public/map-models/LICENSE.md)

## Drive controls

- **Explore → 3D ground view** opens manual driving. Use WASD or arrows, Space to brake, or the on-screen steering and pedal buttons. Street and Game Mode use the same road-guided bicycle controller.
- **Navigate** provides route driving, a visible speed readout and a Fast preview toggle between 1× and 8×. Take manual control carries forward your speed and heading. Return to route picks up nearby progress when the car is within 12 m of the planned path. A detour leaves the trip paused when you return.
- **Vehicle settings** saves paint, acceleration, brake strength, steering rate, and camera lag in browser storage. The defaults are 3.2 m/s² acceleration, 6.5 m/s² braking, 1.85 rad/s steering rate, and 290 ms camera yaw damping.

Manual movement applies bounded bicycle steering on the road graph, eases into connecting edges, and slows in advance of sharp bends. A fixed 30 Hz update advances motion and interpolates the pose for rendering. Simulation multipliers change elapsed simulated time. The browser tests reproduce the same distance at 30, 60, and 120 Hz. Posted limits take precedence, with 25 mph residential and 35 mph arterial defaults. Low-speed service roads use a 15 mph default.

Navigate uses the existing Valhalla adapter and a continuous speed profile with acceleration and braking limits. The profile reaches zero at the mapped control and keeps the 2.5-second simulated stop. Route following still uses the road-level route geometry. Live signal phases, lane centerlines and rerouting after a detour belong to the later route stage.

## Compare the vehicle

The same campus approach, Streets map style, viewport and camera settings are used for each pair.

- Close orbit view. [Before](../screens/stage-3-car-before.png) · [After](../screens/stage-3-car-after.png)
- Standard chase view. [Before](../screens/stage-3-chase-before.png) · [After](../screens/stage-3-chase-after.png)

A short drive through a bend shows the front wheels turn and the body lean as the chassis follows the road. On release or braking the rear lights brighten and the nose settles. In Navigate an upcoming turn starts the corresponding indicator, and the pavement cue still leads the car onto the exit street.

## Browser verification

The South Main to Hill Street live drive passed at 1×. The car stayed in frame for all 917 samples and the pavement cue appeared at 166 m. The matching pre-upgrade run first showed the cue at 165 m. Both fresh Chrome runs measured 33.4 ms p95 inter-frame intervals, with no sharp building-count drops. The earlier Stage 1 run recorded 16.8 ms on the same route. The matched runs reflect this session's conditions and do not establish the cross-device frame budget.

On East Stadium Boulevard, both browser runs started at the same position and held the accelerator for 5.5 seconds at 1×. The posted limit in the local OSM snapshot is 35 mph. The earlier car reached 43 km/h. The new car reached 56 km/h. Holding Space brought the new car to a displayed 0 km/h in about 2.8 seconds, including the readout refresh.
