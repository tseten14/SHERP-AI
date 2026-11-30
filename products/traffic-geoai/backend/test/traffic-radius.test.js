const assert = require('node:assert/strict');
const { once } = require('node:events');
const http = require('node:http');
const test = require('node:test');
const express = require('express');
const trafficApi = require('../routes/traffic-api');

async function listen(server) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return `http://127.0.0.1:${server.address().port}`;
}

test('radius analysis uses one OSM query and counts overlapping features once', async (t) => {
    const requests = [];
    const upstream = http.createServer(async (req, res) => {
        let body = '';
        for await (const chunk of req) body += chunk;
        requests.push(new URLSearchParams(body).get('data'));
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ elements: [
            { type: 'way', id: 1, nodes: [1, 2], tags: { highway: 'primary', bridge: 'yes', name: 'Main Street' } },
            { type: 'node', id: 2, lat: 42.28, lon: -83.74, tags: { highway: 'traffic_signals' } },
            { type: 'node', id: 3, lat: 42.28, lon: -83.74, tags: { highway: 'bus_stop' } },
            { type: 'way', id: 1, nodes: [1, 2], geometry: [{lat:42.28,lon:-83.75},{lat:42.28,lon:-83.73}], tags: { highway:'primary', bridge:'yes', name:'Main Street', maxspeed:'25 mph' } },
            { type: 'way', id: 4, tags: { amenity: 'parking' } },
        ] }));
    });
    t.after(() => upstream.close());
    const upstreamUrl = await listen(upstream);
    const oldOverpassUrl = process.env.OVERPASS_URL;
    process.env.OVERPASS_URL = upstreamUrl;
    t.after(() => {
        if (oldOverpassUrl === undefined) delete process.env.OVERPASS_URL;
        else process.env.OVERPASS_URL = oldOverpassUrl;
    });

    const app = express();
    app.use(express.json());
    app.use('/api', trafficApi);
    const server = http.createServer(app);
    t.after(() => server.close());
    const url = await listen(server);
    const response = await fetch(`${url}/api/traffic-analysis`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lat: 42.28, lon: -83.74, radiusMiles: 0.1 }),
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(requests.length, 1);
    assert.match(requests[0], /out body center;/);
    assert.match(requests[0], /out body geom;/);
    assert.equal(result.visualData.roadSegments[0].speedLimit, '25 mph');
    assert.equal(result.visualData.roadSegments[0].id, 1);
    assert.ok(result.visualData.roadSegments[0].lengthMeters > 1500);
    assert.equal(result.data.roads.totalLength, 0.32); // 0.1-mile circle diameter in km
    assert.equal(result.metadata.waysWithGeometry, 1);
    assert.equal(result.data.roads.total, 1);
    assert.equal(result.data.trafficSignals, 1);
    assert.equal(result.data.busStops, 1);
    assert.equal(result.data.parkingAreas, 1);
    assert.equal(result.data.bridgesAndTunnels, 1);
    assert.equal(result.metadata.elementsProcessed, 4);
    assert.equal(result.visualData.poiMarkers.length, 2);
});
