# Using SherpAI

SherpAI brings together an Ann Arbor map, two simulations, a real estate explorer, and tools for reviewing maps, imagery, transportation, and emissions data. After signing in, use **Workspaces** to move between tools in the same browser window. Use **Settings** to find this guide or check your session.

Choose **Ask SherpAI** in the header (the speech bubble on smaller screens). Select a suggested question or ask about the current page. Use Enter to send, Shift+Enter for a new line and Escape to close. **Clear chat** removes the conversation. Answers can be wrong, so check important steps against this guide. Chat sends your question, recent exchanges and page name to OpenAI. Leave out passwords and private data. Before sign-in, the button offers account help.

## How the site is organized

| Where to start | What you can do there |
| --- | --- |
| [Home](/) | Open Explore Map, switch workspaces, or browse selected projects. |
| [Work](/work) | Read case studies about project methods, sources, and limitations. |
| [Explore Map](/map) | Search Ann Arbor, inspect features in 2D or 3D and compare routes in Navigation. |
| [Driving Simulation](/maps/realworld-simulation) | Follow a route in a street-level reconstruction of Ann Arbor. |
| [World Simulation](/maps/gaming-simulation) | Explore a larger interactive world in a separate simulation. |
| [Real Estate](/maps/real-estate) | Look up Ann Arbor addresses, buildings, and parcels. |
| [Data Ingestion Pipeline](/tools/geodata-engine) | Find invalid coordinates and duplicate IDs in CSV or GeoJSON, export cleaned data and compare map versions. |
| [MapDiff AI](/tools/mapdiff-ai) | Test the trained model, see its mistakes and review suggested map changes. |
| [Settings](/settings) | View the signed-in account, sign out, or open the user and developer guides. |

The main site includes the maps and simulations. Analysis tools open inside the workspace and depend on services configured for that installation. The **Workspaces** menu shows what is available to you.

## Access and accounts

- **Sign in** with your SherpAI username and password. Use **Create an account** when this installation offers public registration. Use the password control to check what you typed before submitting.
- **Settings** shows your username and when the current session expires. **Sign out** returns you to sign-in. Opening a protected page while signed out takes you back to that page after you sign in.
- Export work you need to keep using the controls in the workspace. Open tabs and map positions are useful while you work and can reset when you reload.

## Explore Map and Navigation

1. Open [Explore Map](/map) and search for an address, place, or longitude and latitude. Ann Arbor is the area with the detailed local inventory.
2. Open **City layers** to show roads, buildings, places, or trees. Switch to **3D** to see building height and select a feature to inspect the available source and attributes.
3. Open **Navigation** below **Campus shortcuts**. On a phone, open **Map tools** first. Search for each location and choose a match, or use the pin buttons to pick points on the map.
4. Compare estimated times for **Car**, **Truck**, **Walk**, and **Cycle**. Choose a mode, then select a route in the list or tap its line or time on the map. Open **Step-by-step directions** for the selected route.

Times cover the routed portion of the trip and do not include live traffic. Truck routes use the loaded semitrailer profile. Check for a gap between the mapped road and your destination. Use posted signs and current travel information for a real journey.

Building heights can come from surveys, mapped tags, or estimates. Read the source and height fields when a result matters. Terrain elevation is optional and can change how buildings meet the ground.

## Driving Simulation

[Driving Simulation](/maps/realworld-simulation) starts on Thompson Street by Munger Graduate Residences, with the Hadley Family Recreation & Well-Being Center already selected as the destination.

1. Leave those endpoints in place for a first drive, or use the route planner to search for different places.
2. Choose a **Car** or **Truck**, select **Calculate route**, then **Start route**.
3. Drag across the scene to look around during the drive. The vehicle continues along its route. Use the control next to the speed readout to change camera presets, or select **Recenter** to restore the preset's angle.
4. Pause the route, move the progress slider, or select **Restart** to revisit part of the route. Open **Traffic & Pedestrians** to change how busy the scene is. The defaults are **Balanced** rendering and a **2 km** scene radius. If your device struggles, try a smaller radius or the **Performance** profile.

On your local server, select **Ann Arbor Offline** and set **Scene radius** to **5 km** for a larger drive, or [open the 5 km scene directly](/maps/realworld-simulation?driving=offline&radius=5000). The 2 km and 5 km scenes are saved separately. Both start with **Reality+** graphics and **High** actor detail. Use 2 km for a smaller memory footprint. Choose the radius before planning a route. Changing it reloads the scene and clears the current route.

Playback speed applies to your vehicle, traffic, walkers and signals. **Pause** holds the route while traffic continues. **Pause simulation** freezes the scene clock.

The minimap shows your selected route, and the route planner shows upcoming turns. Pavement details such as stop bars and crossing markings appear where supported by the mapped features. In **Truck**, the planner uses a loaded semitrailer and mapped access, clearance and weight limits. It may end on a nearby road if the destination cannot be reached by the truck. Check the route note for the remaining distance.

After calculating a route, choose **Lead vehicle stop** to see a scripted braking and restart sequence. **Simulated perception** is a debug view of actor positions and mapped walls. Use **Session recorder** to capture your own drive and export a GeoJSON track.

During playback, the vehicle slows and yields when traffic blocks its path. It resumes automatically when there is room to proceed. A mapped structure that blocks the route appears as a route obstruction.

Roads and terrain come from mapped data. The app reconstructs the street scene with illustrative vehicles, building finishes, and simulated traffic and pedestrians. In some deployments, reported U-M bus positions also appear with a source label. The reconstruction and truck routing depend on available map data. Use current restrictions and posted signs for real travel.

## World Simulation

Open [World Simulation](/maps/gaming-simulation). Choose **Car**, **On foot** or **Drone** to explore manually. Use **Globe** → **Walk somewhere new** to change location. Search, remote scenery and live weather require a connection. For a planned trip with simulated traffic, use [Driving Simulation](/maps/realworld-simulation).

Under **Graphics**, **Auto · smoother** adjusts the 3D resolution as you move. On computers using software rendering, it starts at half resolution and uses simpler lighting. **Full resolution** restores display detail and may run more slowly.

## Ann Arbor Real Estate Explorer

Open [Real Estate](/maps/real-estate) and search an address or select a point, building, or parcel on the map. Use the property information panel to see the city record, nearby features, and available source details. Switch between 2D, 3D, property orbit, and aerial views. Building height appears in 3D where the city supplies it.

Where the city provides a building outline, use **Front door** to see the exterior. Choose **Enter building** and walk with WASD or the on-screen arrows. Use **Exit building** or Escape to return outside. The simulation estimates the finishes and layout. Check the **Interior** tab for any approved photos, plans or tours.

Use the room buttons to move between tour photos. If the panorama loses its graphics connection, you can still view the photo and select other rooms.

Sale and rental listings, history, and enquiries depend on the data and settings available to the installation. Use the displayed source and date to judge what a record covers. For a valuation, boundary, or property decision, verify the record with the appropriate city office or provider.

## Mapping

Start with [MapDiff AI](/tools/mapdiff-ai) → **Model lab**. At the initial 0.80 m shift, the base model calls the crossing unchanged. The fine-tuned model flags it as modified. Drag the slider back to zero to see both agree. Try **Map only** or **Survey only** to simulate a missing or new marking.

In **Training & results**, move the epoch sliders to see how training and validation loss changed. The first table compares both networks with a distance rule. The second shows which edits the model missed. Download the full report or open the training notebook to repeat the experiment. These samples work without a survey database.

To review your own map, follow these steps.

1. Open [Data Ingestion Pipeline](/tools/geodata-engine). Operators can choose **Use bridge example** to clean 96 sample rows into 91 Ann Arbor crossings or upload a CSV or GeoJSON file. Choose **Validate dataset** to check locations, shapes and duplicate IDs. Validation stores the file and shares the report with signed-in users. It leaves published maps unchanged.
2. Review the corrections and download the quality report. Correct any errors and validate again. Download the clean CSV or GeoJSON directly from **Processing**. Choose **Publish map version** for a complete map or **Save observation** for field evidence. Under **Results**, download the saved GeoJSON or open **Published maps and history**. Readers go straight to the catalog. Use **Version** and **Compare with** to inspect a map revision.
3. Open [MapDiff AI](/tools/mapdiff-ai) → **Compare maps**, select a map version and a survey observation, then run a comparison. Review the original, observation, and proposed changes together. An operator must accept a proposal to publish an updated map version.
4. From the published version, select **Open in Driving Simulation** to view it in the scene. Use **Center on overlay** if the simulation is open elsewhere.

MapDiff currently compares aligned map features such as crosswalks and lane boundaries. Review suggested edits against the source before accepting them. If a mapping service is unavailable, use **Retry connection** in GeoData or contact the installation owner.

## Analysis tools

| Tool | What to do with the result |
| --- | --- |
| **A2 Building Footprints** | Scan a square on satellite imagery and review the candidate outlines before adding them to a trusted layer. |
| **CV Scan Satellite** | Open **Facade Mapper**, select **Entrances** and **SAM 3**, then upload a street-level photo or screenshot. Check the boxes against the image. Use **Buildings** for satellite scans and **Venues** for the location finder. |
| **ThermalPredict AI** | Upload an RGB aerial image to estimate relative thermal intensity. Add an optional thermal image of the same scene to compare the prediction with a reference. |
| **Traffic GeoAI** | Choose a location and radius to inspect road features and compare routes. Contact search uses a separate sign-in and database. |
| **3D Emission Map** | Choose a country and year to explore Climate TRACE greenhouse-gas estimates. Bubble size reflects estimated emissions and color shows the sector. Some records describe a larger area and appear at a representative point. |
| **Autonomy Roadmate** | Compare candidate routes, change the scoring assumptions and inspect how often each route wins across trials. |

The emissions map includes the United States, Canada, Mexico, Uganda, and Nepal. Choose **United States**, then use **U.S. state** or click a state outline on the map. All 50 states are listed. Select a year to see the available Climate TRACE estimate. The statewide inventory gives the estimate for the whole state, while the map displays geolocated records. Check the geography, year, units, and coverage before comparing or citing a result.

## If something fails to load

- For an empty map, check the selected layers and whether the location is in the supported area. Refresh after a tile or connection error.
- For a missing emissions result, check the country, state, and year, then select **Retry** if shown.
- If an analysis tool stays on its startup screen, try **Retry tool** when available. The installation owner can check its companion service.
- When reporting a problem, include the workspace, location, and the message shown. For analysis results, also include the date or year and the source label.
