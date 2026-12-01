# Using SherpAI

SherpAI is a map studio for Ann Arbor and a set of review tools that sit beside it. You use it in a web browser. You do not install a separate app for each tool.

This guide explains what each part of the product does, what you can trust on screen, and what to do when something looks wrong. It does not describe how the software is built.

## Sign in

Some pages are open. Changing data, and opening the analysis tools, asks you to sign in.

- **Create an account** at Sign up, when registration is turned on.
- **Sign in** with the username and password you chose.
- Your session stays on this browser until it expires. **Settings** shows the username and when the session ends.
- **Sign out** from the header or from Settings. Signing out ends the session on this browser.

If a tool says you must sign in, use the link it offers and come back. Your map position is not a saved project; it is the view you have open right now.

## Home

The home page is the front door.

- **Open Explore Map** starts the Ann Arbor map.
- **Workspaces** lists the other places you can go: driving, the world walk, and the analysis tools.
- **Selected work** describes past projects. Those pages explain methods and limits. They are not live city data.

## Explore Map

Explore Map is the street map of Ann Arbor. Search for a place, address, or pair of coordinates, then move around the city.

**2D and 3D.** The control in the corner switches the view. In 3D, buildings rise from their footprints. Walls should look solid. Paths and grass belong on the ground, not inside a building. If a building looks ghosted or striped, refresh the page. Terrain elevation, when it is turned on in the layer list, can still make a roof sit slightly off the ground on steep blocks.

**Layers.** Open the layer list to show or hide buildings, trees, roads, places, and other city features. Building transparency applies to the flat map. In the pitched 3D view, buildings stay opaque so the ground does not show through the walls.

**Click a feature.** A panel names what you clicked: a building, a road, a tree, a place. Heights are estimates or survey values from the city inventory, not a tape measure you just took.

**Navigate.** Navigate mode is for following a route on the same map. It uses the road network. It is not a turn-by-turn consumer navigation product, and it does not replace a licensed routing service for public directions.

## Driving Simulation

Driving Simulation uses the same Ann Arbor map as a street you can drive. Pick a vehicle, or switch to a drone view, and move through downtown.

What you see is a model of mapped roads, building footprints, and terrain. It is not a live camera feed and not a game world that invents streets. If the map does not have a road, the simulation does not invent one for you to drive on.

## World Simulation

World Simulation is a walkable view of a larger street world. Use it to move through a planet-scale scene. It is separate from the Ann Arbor driving scene. Treat it as a demonstration of movement, not as the city inventory.

## Analysis tools

These open inside the SherpAI window. On a laptop running the full studio, they start with the site. On the public site, the emissions map is the tool that is hosted for everyone. The others appear when this computer is running them.

### A2 Building Footprints

Draw or place a square on satellite imagery and look for building outlines. The result is a **candidate** layer for a person to accept or reject. It is not an official building survey. A shape outside the city boundary can still be scanned. Always compare candidates with imagery and with any layer your team already trusts.

### CV Scan Satellite

Look at satellite or street imagery and map what a detector thinks it sees, including building fronts. You can drop a screenshot onto the small tray so the tool can line the picture up with the map. Detections are suggestions. They are wrong often enough that a person should confirm them before anyone acts on them.

### ThermalPredict AI

Turn an ordinary color photo into an estimated heat picture. The colors are a model’s guess about temperature patterns, not a reading from a thermometer on that wall. Use it to illustrate a question, then check it against a real thermal camera or another source before you publish a number.

### Traffic GeoAI

Review traffic-related places and, where a local contact list is loaded, look up organizations near the map. Contact rows come from the database configured for this computer. If that database is not running, the traffic view can open while the contact list stays empty.

### 3D Emission Map

Show greenhouse-gas estimates from Climate TRACE for a chosen country and year. Countries in the menu are the United States, Canada, Mexico, Uganda, and Nepal. Bubble size follows the size of the estimate. Color follows the sector (power, transport, and so on).

Read the totals as **mapped records from that dataset**, not as a country’s complete official inventory. Some records are individual sites. Others cover a wider area and are drawn at a center point. A year with no dots means the data request failed or returned nothing; use Retry. The first load of a large country can take a short while.

### Autonomy Roadmate

Compare routes and look at how complete the road data is for a trip. It helps a person judge a path. It does not drive a vehicle and it does not send instructions to a car.

## What you can rely on

| On screen | Treat it as |
| --- | --- |
| Roads, building footprints, and place names on Explore Map | The mapped city inventory and OpenStreetMap, which can be incomplete or out of date |
| Building height in 3D | A stored height or an estimate, labeled when you inspect the building |
| Driving and walking scenes | The same mapped geometry, drawn for movement |
| Footprints, detections, and thermal colors | Model suggestions that need a person to review |
| Emission bubbles and totals | Climate TRACE estimates for the records that could be placed on the map |
| Case-study pages | Explanations of method. They are not a live feed |

SherpAI does not silently replace a missing measurement with a made-up one. If a total cannot be computed, the screen should say the figure is unavailable.

## Settings

Open **Settings** from the header.

- **Your account** shows who is signed in and when the session expires.
- **Documentation** is this guide.
- **System design** is the technical description for people who change the software. You can skip it.

## When something looks wrong

1. Refresh the page. Map tiles and the emissions service sometimes fail on the first try.
2. Check that you are in the mode you meant: 2D versus 3D, Explore versus Drive.
3. Turn **Terrain elevation** off if buildings seem to float or clip the ground, then turn it back on if you need relief.
4. For the emissions map, confirm the country and year, then press **Retry**.
5. If an analysis tool stays on “starting” or “could not load,” the program behind it is not running on this computer. The public emissions map does not need that local program.

For a wrong building outline, a bad detection, or an emissions figure you plan to cite, record the place, the year, and the source named on screen, and review it outside the app before you publish it.
