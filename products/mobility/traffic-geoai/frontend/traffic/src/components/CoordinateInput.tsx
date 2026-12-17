import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Search, Navigation, Route, Map as MapIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";

interface CoordinateInputProps {
  onSubmit: (lat: number, lon: number, destLat?: number, destLon?: number, radius?: number) => void;
  isLoading: boolean;
  initialLat?: number;
  initialLon?: number;
  initialRadius?: number;
  mapDestination?: [number, number] | null;
  /** Controlled tab: Area vs Driving route (parent drives map + stale-result clearing). */
  mode: "radius" | "route";
  onModeChange: (mode: "radius" | "route") => void;
  /** Updates the map preview as the destination fields change. */
  onOriginPreviewChange?: (lat: number, lon: number, radius?: number) => void;
  onDestinationPreviewChange?: (destination: [number, number] | null) => void;
}

function validCoordinates(lat: number, lon: number) {
  return Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lon) && Math.abs(lon) <= 180;
}

export function CoordinateInput({
  onSubmit,
  isLoading,
  initialLat = 40.7128,
  initialLon = -74.006,
  initialRadius = 0.1,
  mapDestination,
  mode,
  onModeChange,
  onOriginPreviewChange,
  onDestinationPreviewChange,
}: CoordinateInputProps) {
  const formatRadiusMi = (r: number) => (r % 1 === 0 ? String(r) : r.toFixed(1));

  const [locationError, setLocationError] = useState("");
  const [lat, setLat] = useState(initialLat.toString());
  const [lon, setLon] = useState(initialLon.toString());

  // Only apply example destinations to their matching presets.
  const nycExample = mode === "route" && initialLat === 40.7128 && initialLon === -74.006;
  const autoExample = useRef(nycExample);
  const stadium = initialLat === 42.2796 && initialLon === -83.7438;
  const [destLat, setDestLat] = useState(nycExample ? "40.7580" : "");
  const [destLon, setDestLon] = useState(nycExample ? "-73.9855" : "");
  useEffect(() => {
    if (!mapDestination) return;
    autoExample.current = false;
    setLocationError("");
    setDestLat(String(mapDestination[0]));
    setDestLon(String(mapDestination[1]));
  }, [mapDestination]);

  const [radius, setRadius] = useState(initialRadius);

  // Geolocation callbacks cannot be cancelled. Discard a late fix after a
  // newer selection, workspace update, submission or unmount.
  const locationRequest = useRef<symbol | null>(null);
  useEffect(() => {
    return () => {
      locationRequest.current = null;
    };
  }, [mode, initialLat, initialLon, lat, lon, destLat, destLon, isLoading]);

  // Commit valid edits on blur so the map stays still during partial input.
  const previewOrigin = (nextLat: number, nextLon: number, nextRadius = radius) => {
    if (!validCoordinates(nextLat, nextLon)) return;
    if (nextLat === initialLat && nextLon === initialLon && nextRadius === initialRadius) return;
    onOriginPreviewChange?.(nextLat, nextLon, mode === "radius" ? nextRadius : undefined);
  };

  // Sync with parent when center changes (e.g. from map click)
  useEffect(() => {
    if (autoExample.current && (initialLat !== 40.7128 || initialLon !== -74.006)) {
      autoExample.current = false;
      setDestLat("");
      setDestLon("");
    }
    setLat(initialLat.toString());
    setLon(initialLon.toString());
  }, [initialLat, initialLon]);

  useEffect(() => {
    setRadius(initialRadius);
  }, [initialRadius]);

  const dLat = parseFloat(destLat);
  const dLon = parseFloat(destLon);
  useEffect(() => {
    if (mode !== "route") return;
    onDestinationPreviewChange?.(validCoordinates(dLat, dLon) ? [dLat, dLon] : null);
  }, [mode, dLat, dLon, onDestinationPreviewChange]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const latNum = parseFloat(lat);
    const lonNum = parseFloat(lon);

    if (!validCoordinates(latNum, lonNum)) return;

    if (mode === "route") {
      if (!validCoordinates(dLat, dLon)) return;
      onSubmit(latNum, lonNum, dLat, dLon);
    } else {
      onSubmit(latNum, lonNum, undefined, undefined, radius);
    }
  };

  const handleGetCurrentLocation = (target: "origin" | "destination" = "origin") => {
    setLocationError("");
    const request = Symbol();
    locationRequest.current = request;
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          if (request !== locationRequest.current) return;
          if (target === "origin") {
            setLat(position.coords.latitude.toFixed(6));
            setLon(position.coords.longitude.toFixed(6));
            previewOrigin(
              Number(position.coords.latitude.toFixed(6)),
              Number(position.coords.longitude.toFixed(6)),
            );
          } else {
            autoExample.current = false;
            setDestLat(position.coords.latitude.toFixed(6));
            setDestLon(position.coords.longitude.toFixed(6));
          }
        },
        () => {
          if (request === locationRequest.current)
            setLocationError("Location unavailable. Enter coordinates or select a point on the map.");
        },
        { timeout: 10000 },
      );
    } else {
      setLocationError("Location unavailable. Enter coordinates or select a point on the map.");
    }
  };

  const presetLocations = [
    { name: "Ann Arbor", lat: 42.2796, lon: -83.7438 },
    { name: "NYC", lat: 40.7128, lon: -74.006 },
    { name: "LA", lat: 34.0522, lon: -118.2437 },
    { name: "Chicago", lat: 41.8781, lon: -87.6298 },
    { name: "London", lat: 51.5074, lon: -0.1278 },
    { name: "Tokyo", lat: 35.6762, lon: 139.6503 },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="traffic-input space-y-4"
    >
      <div className="flex rounded-lg border border-border bg-muted/40 p-1">
        <button
          type="button"
          onClick={() => onModeChange("radius")}
          aria-pressed={mode === "radius"}
          className={`flex flex-1 items-center justify-center gap-2 rounded-md py-2 text-sm font-semibold transition-colors ${
            mode === "radius"
              ? "bg-card text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <MapIcon className="h-4 w-4" /> Area radius
        </button>
        <button
          type="button"
          onClick={() => {
            if (mode !== "route" && !destLat && !destLon && Number(lat) === 40.7128 && Number(lon) === -74.006) {
              autoExample.current = true;
              setDestLat("40.7580");
              setDestLon("-73.9855");
            }
            onModeChange("route");
          }}
          aria-pressed={mode === "route"}
          className={`flex flex-1 items-center justify-center gap-2 rounded-md py-2 text-sm font-semibold transition-colors ${
            mode === "route" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Route className="h-4 w-4" /> Driving route
        </button>
      </div>

      {locationError && (
        <p role="alert" className="text-sm text-destructive">
          {locationError}
        </p>
      )}
      <form onSubmit={handleSubmit} className="space-y-4">
        <fieldset disabled={isLoading} className="min-w-0 space-y-4">
          {/* Origin Inputs */}
          <div className="space-y-3">
            <Label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">
              {mode === "route" ? "Origin Point" : "Center Point"}
            </Label>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="latitude" className="text-xs">
                  Latitude
                </Label>
                <Input
                  id="latitude"
                  type="number"
                  step="any"
                  min={-90}
                  max={90}
                  required
                  value={lat}
                  onBlur={() => previewOrigin(parseFloat(lat), parseFloat(lon))}
                  onChange={(e) => setLat(e.target.value)}
                  placeholder="40.7128"
                  className="font-mono text-sm bg-secondary/50 border-border/60 h-10"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="longitude" className="text-xs">
                  Longitude
                </Label>
                <Input
                  id="longitude"
                  type="number"
                  step="any"
                  min={-180}
                  max={180}
                  required
                  value={lon}
                  onBlur={() => previewOrigin(parseFloat(lat), parseFloat(lon))}
                  onChange={(e) => setLon(e.target.value)}
                  placeholder="-74.006"
                  className="font-mono text-sm bg-secondary/50 border-border/60 h-10"
                />
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handleGetCurrentLocation("origin")}
              className="w-full text-xs h-8"
            >
              <Navigation className="w-3 h-3 mr-2" /> Current Location
            </Button>
          </div>

          <AnimatePresence mode="wait">
            {mode === "radius" && (
              <motion.div
                key="radius-mode"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="space-y-3 pt-2"
              >
                <div className="flex items-center justify-between">
                  <Label className="text-sm font-medium">Radius</Label>
                  <span className="text-sm font-mono text-primary font-medium">{formatRadiusMi(radius)} mi</span>
                </div>
                <Slider
                  aria-label="Analysis radius"
                  aria-valuetext={`${formatRadiusMi(radius)} miles`}
                  value={[radius]}
                  onValueChange={(value) => setRadius(value[0])}
                  disabled={isLoading}
                  onValueCommit={([next]) => previewOrigin(parseFloat(lat), parseFloat(lon), next)}
                  min={0.1}
                  max={1}
                  step={0.1}
                  className="py-2"
                />
                <div className="flex justify-between text-xs text-muted-foreground font-light">
                  <span>0.1 mi</span>
                  <span>1 mi</span>
                </div>
              </motion.div>
            )}

            {mode === "route" && (
              <motion.div
                key="route-mode"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="space-y-3 pt-2"
              >
                {stadium && (
                  <button
                    type="button"
                    className="text-sm text-primary underline"
                    onClick={() => {
                      autoExample.current = false;
                      setDestLat("42.2658");
                      setDestLon("-83.7487");
                    }}
                  >
                    Try Michigan Stadium
                  </button>
                )}
                <Label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">
                  Destination Point
                </Label>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="destination-latitude" className="text-xs">
                      Latitude
                    </Label>
                    <Input
                      id="destination-latitude"
                      type="number"
                      step="any"
                      min={-90}
                      max={90}
                      required
                      value={destLat}
                      onChange={(e) => {
                        autoExample.current = false;
                        setDestLat(e.target.value);
                      }}
                      placeholder="Lat"
                      className="font-mono text-sm bg-secondary/50 border-border/60 h-10"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="destination-longitude" className="text-xs">
                      Longitude
                    </Label>
                    <Input
                      id="destination-longitude"
                      type="number"
                      step="any"
                      min={-180}
                      max={180}
                      required
                      value={destLon}
                      onChange={(e) => {
                        autoExample.current = false;
                        setDestLon(e.target.value);
                      }}
                      placeholder="Lon"
                      className="font-mono text-sm bg-secondary/50 border-border/60 h-10"
                    />
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleGetCurrentLocation("destination")}
                  className="w-full text-xs h-8"
                >
                  <Navigation className="w-3 h-3 mr-2" /> Current Location
                </Button>
              </motion.div>
            )}
          </AnimatePresence>

          {mode === "radius" && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-2">
              <Label className="text-xs text-muted-foreground">City presets</Label>
              <div className="grid grid-cols-3 gap-1.5">
                {presetLocations.map((loc) => (
                  <motion.button
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.95 }}
                    key={loc.name}
                    type="button"
                    onClick={() => {
                      setLocationError("");
                      setLat(loc.lat.toString());
                      setLon(loc.lon.toString());
                      previewOrigin(loc.lat, loc.lon);
                    }}
                    className="text-xs h-8 font-medium px-1 bg-secondary text-secondary-foreground rounded-md hover:bg-secondary/80 transition-colors"
                  >
                    {loc.name}
                  </motion.button>
                ))}
              </div>
            </motion.div>
          )}

          <div className="run-scan">
            <Button
              type="submit"
              disabled={isLoading}
              className="w-full h-11 bg-primary hover:bg-primary/90 text-primary-foreground font-medium border-0 transition-colors"
            >
              {isLoading ? (
                <>
                  <div className="w-4 h-4 mr-2 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin" />
                  Analyzing...
                </>
              ) : (
                <>
                  <Search className="w-4 h-4 mr-2" />
                  Analyze Traffic
                </>
              )}
            </Button>
          </div>
        </fieldset>
      </form>
    </motion.div>
  );
}
