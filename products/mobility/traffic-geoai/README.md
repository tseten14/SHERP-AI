# Traffic GeoAI and Geocoded Database

Traffic GeoAI compares modeled routes and inspects mapped streets, signals and transit. The geocoded contacts app shares the Express server. MongoDB stores contacts.

For Ann Arbor’s local streets and Valhalla routes, run `npm run dev` from the **SherpAI repository root** and open `/tools/traffic-geoai`. For just the public network and contacts, run `npm run dev:companions -- traffic` from the same root and open [Traffic](http://127.0.0.1:8184/traffic/). This launcher builds both frontends before starting Express.

The commands below run in **`products/mobility/traffic-geoai/`**. See the [frontend guide](frontend/traffic/CODEBASE_DOCUMENTATION.md) for the data sources and limitations.

## Repository layout

| Folder | Role |
|--------|------|
| **`backend/`** | Express server (`index.js`), routes, Passport auth, Mongo access via `backend/db/connection.js`. |
| **`frontend/contacts/`** | Vite + React contact list (legacy course UI). |
| **`frontend/traffic/`** | Vite + React **Traffic GeoAI** SPA (TypeScript, Tailwind, shadcn). |
| **`database/`** | `config.js` (Mongo URL, DB name, collection) and README — no npm dependencies here. |

Install dependencies for each runnable package:

```bash
npm install                    # root: concurrently only
npm install --prefix backend
npm install --prefix frontend/contacts
npm install --prefix frontend/traffic
```

Or: `npm run install:all` after `npm install` at root (installs backend + both front-end packages).

## Quick start

1. **MongoDB** on `localhost:27017` (defaults match `database/config.js`).

2. **Standalone development** with Express and both Vite apps. The [port cleanup script](scripts/free-dev-ports.mjs) forcibly stops processes using ports 3000, 8080 and 5173. Check those ports before running this command.

   ```bash
   npm run dev
   ```

   - API: **http://127.0.0.1:3000**
   - Contacts: **http://127.0.0.1:5173** — proxies `/api` to the API and **`/traffic`** to the Traffic Vite dev server on **8080** when `npm run dev` is running (HMR).

   Contacts sign-in requires `TRAFFIC_ADMIN_USERNAME` and `TRAFFIC_ADMIN_PASSWORD_HASH` (bcrypt). Set `TRAFFIC_SESSION_SECRET` to at least 32 random characters in production. Restart the API after changing credentials. Traffic analysis is public.

3. **Serve both built apps from Express**

   ```bash
   npm run build:companion
   npm start
   ```

   Open [Traffic](http://127.0.0.1:3000/traffic/) or [Contacts](http://127.0.0.1:3000/).

## Product scripts

| Script | Description |
|--------|-------------|
| `npm run dev` | API + contacts Vite (:5173); `/traffic` proxied to Traffic Vite (:8080) |
| `npm start` | Express API and any built frontend files |
| `npm run build` | Production build of contacts → `frontend/contacts/dist` |
| `npm run build:traffic` | Build Traffic GeoAI → `frontend/traffic/dist` |
| `npm run dev:traffic` | Vite dev for Traffic GeoAI only |
| `npm run build:companion` | Build contacts and Traffic GeoAI |
| `npm run test:api` | Run the backend Node tests |

## Environment (MongoDB)

Optional overrides:

- `MONGO_URL` — default `mongodb://localhost:27017/cmps369`
- `MONGO_DB_NAME` — default `cmps369`
- `MONGO_CONTACTS_COLLECTION` — default `colon1`

## Geocoding (contacts)

Contact addresses are geocoded via [Nominatim](https://nominatim.openstreetmap.org/) (OpenStreetMap). No API key is required.

## Navigation

- From **Contacts**: **Traffic insights** → `/traffic/`.
- Traffic app fetches **`/api/traffic-analysis`** on the same host as the API.
