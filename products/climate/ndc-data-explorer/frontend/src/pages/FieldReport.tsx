/**
 * Screen: a short report from the field.
 *
 * Saved in this browser. A reviewer on the same browser can check it.
 */
import { useEffect, useState } from "react";
import { PageFrame } from "@/components/PageFrame";
import { ndcTargets } from "@/data/uganda-ndc-data";
import { ugandaDistricts } from "@/data/uganda-districts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentRole } from "@/hooks/use-current-role";
import { createActivity, listActivitiesByCreator, type StoredActivity } from "@/lib/activities-store";
import { shrinkPhoto } from "@/lib/shrink-photo";
import { targetTitle } from "@/lib/target-display";

interface SpeechResultEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface SpeechRecognizer {
  lang: string;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: (() => void) | null;
  start: () => void;
}

export default function FieldReport() {
  const { user } = useCurrentRole();
  const [title, setTitle] = useState("");
  const [district, setDistrict] = useState("");
  const [placeNote, setPlaceNote] = useState("");
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoName, setPhotoName] = useState("");
  const [more, setMore] = useState(false);
  const [note, setNote] = useState("");
  const [targetId, setTargetId] = useState("");
  const [roughCost, setRoughCost] = useState("");
  const [responsible, setResponsible] = useState("");
  const [benefits, setBenefits] = useState("");
  const [harm, setHarm] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState<StoredActivity[]>([]);
  useEffect(() => {
    if (!user) return;
    setMine(listActivitiesByCreator(user.id).filter((activity) => activity.kind === "field"));
  }, [user, saved]);
  const voiceReady = typeof window !== "undefined" && ("SpeechRecognition" in window || "webkitSpeechRecognition" in window);

  async function onPhoto(file: File | undefined) {
    setError("");
    if (!file) return;
    setBusy(true);
    try {
      setPhoto(await shrinkPhoto(file));
      setPhotoName(file.name);
    } catch (reason) {
      setPhoto(null);
      setPhotoName("");
      setError(reason instanceof Error ? reason.message : "This phone could not read that photo.");
    } finally {
      setBusy(false);
    }
  }

  function useLocation() {
    setError("");
    if (!navigator.geolocation) {
      setPlaceNote("This phone did not share a location. Pick a district instead.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLatitude(position.coords.latitude);
        setLongitude(position.coords.longitude);
        setPlaceNote("Location saved on this phone.");
      },
      () => setPlaceNote("This phone did not share a location. Pick a district instead."),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  function dictate() {
    const BrowserSpeech = (window as unknown as { SpeechRecognition?: new () => SpeechRecognizer; webkitSpeechRecognition?: new () => SpeechRecognizer }).SpeechRecognition
      ?? (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognizer }).webkitSpeechRecognition;
    if (!BrowserSpeech) return;
    const recognizer = new BrowserSpeech();
    recognizer.lang = "en";
    recognizer.onresult = (event) => {
      const said = event.results[0]?.[0]?.transcript ?? "";
      if (said) setNote((current) => current ? `${current} ${said}` : said);
    };
    recognizer.onerror = () => setError("Voice typing did not work. You can type the note instead.");
    recognizer.start();
  }

  function send() {
    setError("");
    if (!user) {
      setError("Choose a role in the top bar, then try again.");
      return;
    }
    if (!title.trim()) {
      setError("Say what you saw.");
      return;
    }
    if (!district) {
      setError("Pick a district.");
      return;
    }
    try {
      createActivity({
        title: title.trim(),
        description: note.trim() || null,
        organization: null,
        ministry: responsible.trim() || null,
        districts: [district],
        timeframe_start: null,
        timeframe_end: null,
        status: "active",
        workflow_state: "Submitted",
        created_by: user.id,
        kind: "field",
        latitude,
        longitude,
        photo_data_url: photo,
        rough_cost: roughCost.trim() || null,
        who_benefits: benefits.trim() || null,
        harm_to_check: harm.trim() || null,
        links: targetId ? [{ strategy: "NDC", target_id: targetId, relationship_type: "Direct", expected_contribution: null }] : [],
        outputs: [],
        evidence: [],
      });
      setSaved(true);
    } catch {
      setError("This phone could not save the report. Try a smaller photo.");
    }
  }

  if (saved) {
    return (
      <PageFrame title="Saved on this phone" lede="Someone checking reports on this browser can see it. It has not been sent to a national system.">
          <Button className="h-12 text-base" onClick={() => {
            setSaved(false);
            setTitle("");
            setDistrict("");
            setPhoto(null);
            setPhotoName("");
            setNote("");
            setTargetId("");
            setRoughCost("");
            setResponsible("");
            setBenefits("");
            setHarm("");
            setLatitude(null);
            setLongitude(null);
            setPlaceNote("");
          }}>Send another</Button>
      </PageFrame>
    );
  }

  return (
    <PageFrame title="Report from the field" lede="Tell us what you saw. It stays on this phone until someone checks it in this browser.">
      <form className="space-y-6" onSubmit={(event) => { event.preventDefault(); send(); }}>
        <label className="block">
          <span className="text-base font-medium">What did you see?</span>
          <Input value={title} onChange={(event) => setTitle(event.target.value)} className="mt-2 h-12 text-base" />
        </label>
        <label className="block">
          <span className="text-base font-medium">Where?</span>
          <select
            value={district}
            onChange={(event) => setDistrict(event.target.value)}
            className="mt-2 h-12 w-full rounded-md border border-input bg-card px-3 text-base"
            aria-label="District"
          >
            <option value="">Pick a district</option>
            {ugandaDistricts.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <div>
          <Button type="button" variant="outline" className="h-12 text-base" onClick={useLocation}>Use this phone’s location</Button>
          {placeNote && <p className="mt-2 text-sm text-muted-foreground">{placeNote}</p>}
        </div>
        <label className="block">
          <span className="text-base font-medium">Add a photo</span>
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="mt-2 block w-full text-base"
            onChange={(event) => { void onPhoto(event.target.files?.[0]); }}
          />
          {photoName && <p className="mt-2 text-sm text-muted-foreground">{photoName}</p>}
          {photo && <img src={photo} alt="Photo you are about to send" className="mt-3 max-h-48 rounded-lg border border-border" />}
        </label>
        <button type="button" className="text-base font-medium text-primary underline underline-offset-2" aria-expanded={more} onClick={() => setMore((value) => !value)}>
          {more ? "Hide extra details" : "Add more"}
        </button>
        {more && (
          <div className="space-y-4">
            <label className="block">
              <span className="text-sm font-medium">Note</span>
              <Textarea value={note} onChange={(event) => setNote(event.target.value)} className="mt-2 text-base" />
            </label>
            {voiceReady && <Button type="button" variant="outline" onClick={dictate}>Type with your voice</Button>}
            <label className="block">
              <span className="text-sm font-medium">Which climate promise does this relate to?</span>
              <select value={targetId} onChange={(event) => setTargetId(event.target.value)} className="mt-2 h-12 w-full rounded-md border border-input bg-card px-3 text-base" aria-label="Climate promise">
                <option value="">Not sure</option>
                {ndcTargets.map((target) => <option key={target.id} value={target.id}>{targetTitle(target)}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="text-sm font-medium">Rough cost</span>
              <Input value={roughCost} onChange={(event) => setRoughCost(event.target.value)} className="mt-2 h-12 text-base" />
            </label>
            <label className="block">
              <span className="text-sm font-medium">Who is responsible?</span>
              <Input value={responsible} onChange={(event) => setResponsible(event.target.value)} className="mt-2 h-12 text-base" />
            </label>
            <label className="block">
              <span className="text-sm font-medium">Who benefits?</span>
              <Input value={benefits} onChange={(event) => setBenefits(event.target.value)} className="mt-2 h-12 text-base" />
            </label>
            <label className="block">
              <span className="text-sm font-medium">Any harm to check?</span>
              <Textarea value={harm} onChange={(event) => setHarm(event.target.value)} className="mt-2 text-base" />
            </label>
          </div>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button type="submit" className="h-12 w-full text-base" disabled={busy}>{busy ? "Reading the photo…" : "Send"}</Button>
        {mine.length > 0 && (
          <section>
            <h2 className="text-lg font-semibold">Your reports</h2>
            <ul className="mt-2 space-y-2">
              {mine.map((activity) => (
                <li key={activity.id} className="text-sm">
                  <span className="font-medium">{activity.title}</span>
                  <span className="text-muted-foreground"> · {activity.workflow_state === "Submitted" ? "Waiting to be checked" : activity.review_label ?? activity.workflow_state}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </form>
    </PageFrame>
  );
}
