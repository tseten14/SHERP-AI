# Using SherpAI

For a first trip through Ann Arbor, open [Driving Simulation](/maps/realworld-simulation) and keep the suggested route from Munger to Hadley. To explore on your own, open [World Simulation](/maps/gaming-simulation). On a Mac with the local game installed, **Gaming Simulation** also lets you steer through Ann Arbor in Free Roam.

## How the site is organized

On Home or in the map header, open **Workspaces** or press **⌘K** on Mac or **Ctrl+K** on Windows and Linux. Search by name or task. Try **parcel** for Real Estate or **CSV** for Data Ingestion Pipeline. Use the arrow keys and Enter to open a result. See [Accessibility](/accessibility) for more keyboard help.

| Where to start | What you can do there |
| --- | --- |
| [Home](/) | Watch the film, open Explore Map or browse selected projects. |
| [Work](/work) | Read case studies about project methods, sources and limitations. |
| [Footprint review preview](/platform) | Practice reviewing a building outline and export your decisions as a CSV. |
| [Explore Map](/map) | Search Ann Arbor, inspect features in 2D or 3D and compare routes in Navigation. |
| [Driving Simulation](/maps/realworld-simulation) | Plan a car or truck route and watch it play back in a reconstructed street scene. |
| [World Simulation](/maps/gaming-simulation) | Drive, walk or fly a drone in the browser. |
| [Real Estate](/maps/real-estate) | Look up Ann Arbor addresses, buildings and parcels. |
| [Data Ingestion Pipeline](/tools/geodata-engine) | Check and clean CSV or GeoJSON files, then compare map versions. |
| [MapDiff AI](/tools/mapdiff-ai) | Test the trained model, see its mistakes and review suggested map changes. |
| [Settings](/settings) | Check your session, sign out or open the user and developer guides. |

The footprint preview uses fictional shapes. Move the slider to compare layers, select an outline and record a decision. **Download sample CSV** saves the sample IDs and decisions without coordinates. Leaving or reloading clears the decisions. [Capabilities](/capabilities) describes what to bring to a project. [Approach](/approach) covers source review and handoff. For examples by audience, see [mapping and GIS teams](/audiences/mapping), [government and energy agencies](/audiences/government) or [development organizations](/audiences/development).

## Watch the film

Select **Watch the film** on Home or the sign-in page to play **Intelligence for the physical world**. This two-minute film replays a stop on the Munger–Hadley route with different reaction times. The traffic and comparisons are illustrative. Use the player controls for playback, volume and English captions. Close the player with Escape to return to the page.

## Access and accounts

- **Sign in** with your SherpAI username and password, or with the Gmail address saved on that account. If **Continue with Gmail** is shown, Google sign-in stores the address and name in this installation's account database and opens the same session. If **Create an account** is available, choose a username of 3–32 letters, digits or underscores. Enter a password of 8–200 characters, then confirm it. Local and hosted installations can have separate accounts.
- **Settings** shows your username and when the session expires. **Sign out** returns you to sign-in. If you open a protected page while signed out, signing in takes you back to that page.
- Switching workspaces can keep a map or tool open in the background. Export work you want to keep before reloading, signing out or closing the tab. Review [Privacy](/privacy) and [Terms](/terms) before sharing files.

## Ask SherpAI and find help

Open **Ask SherpAI** in the header, shown as a speech bubble on smaller screens. Before sign-in, the button offers account help. After sign-in, try a question about the current page, such as “How do I compare two routes?” Press Enter to send, Shift+Enter for a new line or Escape to close. **Clear chat** clears the visible conversation.

When chat is configured, SherpAI sends your question, recent exchanges and the page name to OpenAI. Leave out passwords, personal records and private locations. The assistant can explain a tool, but it cannot inspect your screen or operate the controls for you. Check important steps against the guide.

In either Settings guide, **Find a section or phrase** searches headings and section text. Enter a button label and select a result to jump to its instructions. For setup commands, open the [developer guide](/settings/developer-guide).

## Explore Map and Navigation

1. Open [Explore Map](/map) and search for an address, place or pair of coordinates separated by a comma. The detailed local inventory covers Ann Arbor.
2. Open **City layers** and use **Filter layers** to find roads, buildings, places or trees. Switch to **3D** to see building height and select a feature to inspect its source and attributes.
3. Open **Navigation** below **Campus shortcuts**. On a phone, open **Map tools** first. Search for each location and choose a match, or use the pin buttons to pick points on the map.
4. Compare estimated times for **Car**, **Truck**, **Walk**, and **Cycle**. Choose a mode, then select a route in the list or tap its line or time on the map. Open **Step-by-step directions** for the selected route.

Choose **Save view** to remember one camera position while the map stays open. Explore elsewhere and select **Restore** to return, or **Replace view** to save a new position.

Times cover the routed portion of the trip and exclude live traffic. Truck routes use the loaded semitrailer profile. Check for a gap between the mapped road and your destination. Use posted signs and current travel information for a real journey.

Building heights can come from surveys, mapped tags, or estimates. Read the source and height fields when a result matters. Terrain elevation is optional and can change how buildings meet the ground.

## Driving Simulation

[Driving Simulation](/maps/realworld-simulation) starts on Thompson Street by Munger Graduate Residences, with the Hadley Family Recreation & Well-Being Center already selected as the destination.

1. Leave those endpoints in place for a first drive, or use the route planner to search for different places.
2. Choose a **Car** or **Truck**, select **Calculate route**, then **Start route**.
3. Drag across the scene to look around during the drive. The vehicle continues along its route. Use the control next to the speed readout to change camera presets, or select **Recenter** to restore the preset's angle.
4. Pause the route, move the progress slider, or select **Restart** to revisit part of the route. Open **Traffic & Pedestrians** to change how busy the scene is. Online scenes start with a **2 km** radius and use **Balanced** rendering unless you have saved another preference. If your device struggles, try a smaller radius or the **Performance** profile.

On a local server with prepared scenes, select **Ann Arbor Offline** and choose **Car**. Keep the server running. The browser checks the street data on the server even when it has a saved copy. Switch to **Online** for truck access and clearance routing.

Choose **Scene radius** before planning. The 2 km and 5 km scenes are stored separately and the whole route must fit inside the selected scene. Both start with **Reality+** graphics and **High** actor detail. Use 2 km for a smaller memory footprint. Changing the radius reloads the scene and clears the current route.

Playback speed applies to your vehicle, traffic, walkers and signals. **Pause** holds the route while traffic continues. **Pause simulation** freezes the scene clock.

The minimap shows your selected route, and the route planner shows upcoming turns. Pavement details such as stop bars and crossing markings appear where supported by the mapped features. In **Truck**, the planner uses a loaded semitrailer and mapped access, clearance and weight limits. It may end on a nearby road if the destination cannot be reached by the truck. Check the route note for the remaining distance.

On routes of at least 60 meters, choose **Lead vehicle stop** under **Scenario** to see a scripted braking and restart sequence. Choose **Road closure** to test a detour where the scene has room for roadworks. **Simulated perception** shows actor positions and mapped walls. Use **Session recorder** to capture a drive and export a GeoJSON track.

During playback, the vehicle slows and yields when traffic blocks its path. It resumes automatically when there is room to proceed. A mapped structure that blocks the route appears as a route obstruction.

Open **Data & performance** to check scene sources and frame timing. If the scene stutters, compare the slowest frames using the **1% low** reading on the same stretch of road. Roads and terrain come from mapped data. Vehicles, building finishes, traffic and pedestrians are illustrative. Reported U-M bus positions appear with a separate source label when available.

## Gaming Simulation on a local Mac

Open **Workspaces** and choose **Gaming Simulation** directly below **Driving Simulation**. The page is on the hosted site as well. Free Roam launches on the Mac running local SherpAI, from a separate game installation than the browser's Ann Arbor Offline scenes.

1. Select **Ann Arbor Free Roam**. If the page says **Installed on this Mac**, skip the download.
2. For a first installation from a local package, choose **Download Game** and unzip it on this Mac. Run **Install in SherpAI.command** once and restart local SherpAI. To play independently, keep the extracted folder together and run **Play Ann Arbor.command** inside it.
3. Pick a vehicle and graphics setting. Choose **Play here** to drive in the current tab or **Launch Game** for a separate Mac window. Both use the local engine and prepared world. The fly-through and physics test track use **Launch Game**.
4. Click the road for keyboard control. Use **W/S** to accelerate, brake and reverse, **A/D** to steer and **Space** for the handbrake. Press **C** to change camera, **M** for the map, **R** to recover and **F** for weather. Open **Controls** on the launcher for more keys.
5. Press **Esc** to pause. Choose **Resume driving** to continue or **Exit to SherpAI** to leave. In the tab, the toolbar also offers **Mute** and **Exit game**. If the drive disconnects, try **Reconnect** before starting a new session.

**Automatic** adjusts rendering resolution toward 60 frames per second on supported hardware. Actual frame rates vary. **Performance** and **Balanced** lower resolution and shadow detail. **Quality**, **Ultra** and **Cinematic** offer higher detail. The tab counts frames drawn to the browser canvas and the Mac window counts engine frames. Physics runs separately at 60 Hz.

After installation, gameplay uses local assets. Keep the local server running to play in a tab. Streets follow geographic data, while finishes, people and traffic behavior are simulated.

## World Simulation

Open [World Simulation](/maps/gaming-simulation). Choose **Car**, **On foot** or **Drone** to explore manually. Use **WASD** to move and drag to look around. Press **V** to bring a car, **F** to enter or leave it and **Esc** to pause. These keys differ from the Free Roam controls.

Press **M** to pick a nearby point, **P** to enter an address or **G** to open **Globe**. Select **Walk somewhere new** to change location. Search, remote scenery and live weather need a connection. Use **Scene settings** to choose a time of day, weather and speed units.

Under **Graphics**, **Auto · smoother** adjusts the 3D resolution as you move. On computers using software rendering, it starts at half resolution and uses simpler lighting. **Full resolution** restores display detail and may run more slowly.

## Ann Arbor Real Estate Explorer

Open [Real Estate](/maps/real-estate) and search an address or select a point, building, or parcel on the map. Use the property information panel to see the city record, nearby features, and available source details. Switch between 2D, 3D, property orbit, and aerial views. Building height appears in 3D where the city supplies it.

Where the city provides a building outline, use **Front door** to see the exterior. Choose **Enter building** and walk with WASD or the on-screen arrows. Use **Exit building** or Escape to return outside. The simulation estimates the finishes and layout. Check the **Interior** tab for any approved photos, plans or tours.

Use the room buttons to move between tour photos. If the panorama loses its graphics connection, you can still view the photo and select other rooms.

Sale and rental listings, history and enquiries depend on the installation. Check the source and date. For valuations, boundaries or property decisions, verify records with the appropriate city office or provider.

If **Property enquiry** is enabled, enter your contact details and message. Check the consent box only if you agree to store them on this installation. Select **Submit enquiry** and keep the reference number. It confirms the enquiry was saved. Any follow-up happens outside SherpAI.

## Mapping

Start with [MapDiff AI](/tools/mapdiff-ai) → **Model lab**. At the initial 0.80 m shift, the base model calls the crossing unchanged. The fine-tuned model flags it as modified. Drag the slider back to zero to see both agree. Try **Map only** or **Survey only** to simulate a missing or new marking.

In **Training & results**, move the epoch sliders to see how training and validation loss changed. The first table compares both networks with a distance rule. The second shows which edits the model missed. Download the full report or open the training notebook to repeat the experiment. These samples work without a survey database.

## Data Ingestion Pipeline and map review

Open [Data Ingestion Pipeline](/tools/geodata-engine). Readers can inspect the catalog and use **Version** and **Compare with** to check revisions. Operators can also upload, validate and publish data. Validation stores the uploaded file and shares the report with signed-in users. Use only data you can share.

1. Choose **Use bridge example** to clean 96 sample rows into 91 Ann Arbor crossings or upload a CSV or GeoJSON file. Select **Validate dataset** to check locations, shapes and duplicate IDs. Validation leaves published maps unchanged.
2. Review the corrections, download the quality report and resolve errors before validating again. Download the clean CSV or GeoJSON from **Processing**.
3. Choose **Publish map version** for a complete map or **Save observation** for field evidence. Under **Results**, download the saved GeoJSON or open **Published maps and history**.
4. Open [MapDiff AI](/tools/mapdiff-ai) → **Compare maps**, select a map version and a survey observation, then run a comparison. Check the original, observation and proposed changes together. An operator must accept a proposal to publish an updated map version.
5. From the published version, select **Open in Driving Simulation** to view it in the scene. Use **Center on overlay** if the simulation is open elsewhere.

MapDiff currently compares aligned map features such as crosswalks and lane boundaries. Review suggested edits against the source before accepting them. If a mapping service is unavailable, use **Retry connection** in GeoData or contact the installation owner.

## Analysis tools

The **Analysis** group in **Workspaces** depends on the installation. To reuse a location, center [Explore Map](/map) first. Switch to CV Building Footprints, CV Scan Satellite, Traffic GeoAI or Autonomy Roadmate. Check the coordinates and choose **Send map center** to share that point with the loaded tool.

| Tool | What to do with the result |
| --- | --- |
| **CV Building Footprints** | Scan a square on satellite imagery and review the candidate outlines before adding them to a trusted layer. Choose **SAM 3** or **SAM 3.1** in Scan when both are listed. |
| **CV Scan Satellite** | Open **Facade Mapper**. The scan target is **Entrances**. Choose **SAM 3**, **SAM 3.1**, **YOLO v9** or **YOLO v8-world**, then upload a street-level photo or screenshot. Check the marks against the image. **Venues** is the location finder. |
| **Geo-Video** | On a local installation, choose **Browse samples** or use authorized road footage. Compare object tracks and lane estimates frame by frame. **SAM 3** and **SAM 3.1** draw a colored silhouette for each object. |
| **ThermalPredict AI** | Upload an RGB aerial image to estimate relative thermal intensity. Add an optional thermal image of the same scene to compare the prediction with a reference. |
| **Traffic GeoAI** | Choose a location and radius to inspect road features and compare routes. Contact search uses a separate sign-in and database. |
| **3D Emission Map** | Choose a country and year to explore Climate TRACE greenhouse-gas estimates. Bubble size reflects estimated emissions and color shows the sector. Some records describe a larger area and appear at a representative point. |
| **Autonomy Roadmate** | Compare candidate routes, change the scoring assumptions and inspect how often each route wins across trials. |

## Geo-Video recordings and exports

From the repository root, `npm run dev` starts the player with the rest of SherpAI. The first run can take longer while uv installs the runtime and the launcher verifies the model downloads. If you see **Workspace unavailable**, check the SherpAI terminal for Geo-Video startup details, then select **Try again**. With the website-only server, start `npm run dev:geo-video` separately.

1. Start with **Open-source CV**. Set **Export privacy & storage** before processing. The analysis runs locally and the estimates are for review after a drive.
2. Switch between **Original** and **Analyzed** to inspect the labels. Choose **Preview export blur** and check for missed faces, plates and visible location text. Display filters only change the player view.
3. Download the annotated MP4 or structured observations before deleting the recording. Reloading loses access to the job. Deletion leaves your original file and downloaded exports intact.

## Emissions by country and state

The emissions map includes the United States, Canada, Mexico, Uganda and Nepal. Choose **United States**, then use **U.S. state** or click a state outline on the map. All 50 states are listed. Select a year to see the available Climate TRACE estimate. The statewide inventory gives the estimate for the whole state, while the map displays geolocated records. Check the geography, year, units, and coverage before comparing or citing a result.

## If something fails to load

- **Empty map** — Check the location and visible layers. Use **Retry catalog** after a loading error or **Reset layers** to undo layer choices.
- **Drive unavailable** — Check which simulation you opened. For Ann Arbor Offline, choose a radius that covers the full route. For Free Roam, check the local runtime message and return to the original game tab or window if a drive is already open.
- **Workspace unavailable** — Give the service time to start and select **Try again**. If the error persists, ask the installation owner to check the service and its address.
- **Missing emissions result** — Check the country, state and year, then select **Retry** if shown.
- **Chat unavailable** — Use the guides in [Settings](/settings). The assistant needs a configured service and a connection.
- **Reporting a problem** — Include the workspace, action, message shown and whether you used the hosted site or a local installation. For data questions, include the source and date. Omit credentials and private records.
